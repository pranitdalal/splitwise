import { NextResponse } from 'next/server'
import { getUser } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase'

export async function GET(request, { params }) {
  try {
    const tokenUser = await getUser()
    if (!tokenUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params

    // Verify user is a member of this group
    const { data: membership } = await supabaseAdmin
      .from('group_members')
      .select('id')
      .eq('group_id', id)
      .eq('user_id', tokenUser.id)
      .single()

    if (!membership) {
      return NextResponse.json({ error: 'Group not found or access denied' }, { status: 404 })
    }

    // Get all members
    const { data: members, error: membersError } = await supabaseAdmin
      .from('group_members')
      .select('user_id, users(id, name, email)')
      .eq('group_id', id)

    if (membersError) {
      return NextResponse.json({ error: 'Failed to fetch members' }, { status: 500 })
    }

    const userMap = {}
    members.forEach((m) => {
      userMap[m.user_id] = { id: m.users.id, name: m.users.name, email: m.users.email }
    })

    // Get all expenses
    const { data: expenses, error: expensesError } = await supabaseAdmin
      .from('expenses')
      .select('id, paid_by, amount')
      .eq('group_id', id)

    if (expensesError) {
      return NextResponse.json({ error: 'Failed to fetch expenses' }, { status: 500 })
    }

    // Get all splits
    const expenseIds = expenses.map((e) => e.id)
    let splits = []
    if (expenseIds.length > 0) {
      const { data: splitsData, error: splitsError } = await supabaseAdmin
        .from('expense_splits')
        .select('expense_id, user_id, amount')
        .in('expense_id', expenseIds)

      if (splitsError) {
        return NextResponse.json({ error: 'Failed to fetch splits' }, { status: 500 })
      }
      splits = splitsData
    }

    // Get settlements
    const { data: settlements, error: settlementsError } = await supabaseAdmin
      .from('settlements')
      .select('payer_id, payee_id, amount')
      .eq('group_id', id)

    if (settlementsError) {
      return NextResponse.json({ error: 'Failed to fetch settlements' }, { status: 500 })
    }

    // Build balance map: balances[creditor][debtor] = amount debtor owes creditor
    // i.e., balances[payer][split_user] = split_amount (payer is owed by split_user)
    const balances = {}

    // Initialize balance map for all members
    const memberIds = Object.keys(userMap)
    memberIds.forEach((a) => {
      balances[a] = {}
      memberIds.forEach((b) => {
        if (a !== b) balances[a][b] = 0
      })
    })

    // Process each expense
    const expenseSplitMap = {}
    splits.forEach((s) => {
      if (!expenseSplitMap[s.expense_id]) expenseSplitMap[s.expense_id] = []
      expenseSplitMap[s.expense_id].push(s)
    })

    expenses.forEach((expense) => {
      const payer = expense.paid_by
      const expSplits = expenseSplitMap[expense.id] || []

      expSplits.forEach((split) => {
        const debtor = split.user_id
        // Skip if payer is same as debtor
        if (payer === debtor) return

        // payer is owed split.amount by debtor
        if (balances[payer] && balances[payer][debtor] !== undefined) {
          balances[payer][debtor] += parseFloat(split.amount)
        }
        if (balances[debtor] && balances[debtor][payer] !== undefined) {
          balances[debtor][payer] -= parseFloat(split.amount)
        }
      })
    })

    // Apply settlements: payer paid payee, so payee owes payer less
    settlements.forEach((settlement) => {
      const { payer_id, payee_id, amount } = settlement
      // payer_id paid payee_id, reducing what payer owes payee
      if (balances[payee_id] && balances[payee_id][payer_id] !== undefined) {
        balances[payee_id][payer_id] -= parseFloat(amount)
      }
      if (balances[payer_id] && balances[payer_id][payee_id] !== undefined) {
        balances[payer_id][payee_id] += parseFloat(amount)
      }
    })

    // Simplify: build net debts
    // netBalance[a][b] > 0 means b owes a net amount
    const netDebts = []
    const processed = new Set()

    memberIds.forEach((a) => {
      memberIds.forEach((b) => {
        if (a >= b) return // avoid duplicates
        const key = `${a}-${b}`
        if (processed.has(key)) return
        processed.add(key)

        const aOwesB = balances[b] ? (balances[b][a] || 0) : 0
        const bOwesA = balances[a] ? (balances[a][b] || 0) : 0

        // Net: positive means b owes a
        const net = bOwesA - aOwesB

        if (net > 0.005) {
          // b owes a net amount
          netDebts.push({
            from_user: { id: b, name: userMap[b]?.name, email: userMap[b]?.email },
            to_user: { id: a, name: userMap[a]?.name, email: userMap[a]?.email },
            amount: parseFloat(net.toFixed(2)),
          })
        } else if (net < -0.005) {
          // a owes b net amount
          netDebts.push({
            from_user: { id: a, name: userMap[a]?.name, email: userMap[a]?.email },
            to_user: { id: b, name: userMap[b]?.name, email: userMap[b]?.email },
            amount: parseFloat((-net).toFixed(2)),
          })
        }
      })
    })

    // Also compute per-user net balance summary
    const userBalances = {}
    memberIds.forEach((uid) => {
      let net = 0
      memberIds.forEach((other) => {
        if (uid === other) return
        net += (balances[uid]?.[other] || 0)
      })
      userBalances[uid] = {
        user: userMap[uid],
        net: parseFloat(net.toFixed(2)), // positive = owed money, negative = owes money
      }
    })

    return NextResponse.json({
      debts: netDebts,
      user_balances: Object.values(userBalances),
    })
  } catch (err) {
    console.error('Get balances error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
