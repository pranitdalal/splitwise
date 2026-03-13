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

    const { data: membership } = await supabaseAdmin
      .from('group_members')
      .select('id')
      .eq('group_id', id)
      .eq('user_id', tokenUser.id)
      .single()

    if (!membership) {
      return NextResponse.json({ error: 'Group not found or access denied' }, { status: 404 })
    }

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

    const { data: expenses, error: expensesError } = await supabaseAdmin
      .from('expenses')
      .select('id, paid_by, amount')
      .eq('group_id', id)

    if (expensesError) {
      return NextResponse.json({ error: 'Failed to fetch expenses' }, { status: 500 })
    }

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

    const { data: settlements, error: settlementsError } = await supabaseAdmin
      .from('settlements')
      .select('payer_id, payee_id, amount')
      .eq('group_id', id)

    if (settlementsError) {
      return NextResponse.json({ error: 'Failed to fetch settlements' }, { status: 500 })
    }

    const memberIds = Object.keys(userMap)

    // owes[A][B] = amount A owes B (one-directional, no mirroring)
    const owes = {}
    memberIds.forEach((a) => {
      owes[a] = {}
      memberIds.forEach((b) => {
        if (a !== b) owes[a][b] = 0
      })
    })

    // Process expenses: each split member owes the payer their split amount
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
        if (payer === debtor) return
        if (owes[debtor] && owes[debtor][payer] !== undefined) {
          owes[debtor][payer] += parseFloat(split.amount)
        }
      })
    })

    // Apply settlements: payer_id paid payee_id → reduces payer_id's debt to payee_id
    settlements.forEach(({ payer_id, payee_id, amount }) => {
      if (owes[payer_id] && owes[payer_id][payee_id] !== undefined) {
        owes[payer_id][payee_id] -= parseFloat(amount)
      }
    })

    // Build net debts by cross-cancelling A↔B
    const netDebts = []
    const processed = new Set()

    memberIds.forEach((a) => {
      memberIds.forEach((b) => {
        if (a >= b) return
        const key = `${a}-${b}`
        if (processed.has(key)) return
        processed.add(key)

        // Net: positive means a owes b more than b owes a
        const net = (owes[a]?.[b] || 0) - (owes[b]?.[a] || 0)

        if (net > 0.005) {
          netDebts.push({
            from_user: userMap[a],
            to_user: userMap[b],
            amount: parseFloat(net.toFixed(2)),
          })
        } else if (net < -0.005) {
          netDebts.push({
            from_user: userMap[b],
            to_user: userMap[a],
            amount: parseFloat((-net).toFixed(2)),
          })
        }
      })
    })

    // Per-user net balance summary
    const userBalances = {}
    memberIds.forEach((uid) => {
      let net = 0
      memberIds.forEach((other) => {
        if (uid === other) return
        net += (owes[other]?.[uid] || 0)  // others owe uid
        net -= (owes[uid]?.[other] || 0)  // uid owes others
      })
      userBalances[uid] = {
        user: userMap[uid],
        net: parseFloat(net.toFixed(2)),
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
