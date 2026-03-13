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

    // Get expenses with payer info
    const { data: expenses, error: expensesError } = await supabaseAdmin
      .from('expenses')
      .select('id, description, amount, paid_by, created_by, created_at, users!expenses_paid_by_fkey(name, email)')
      .eq('group_id', id)
      .order('created_at', { ascending: false })

    if (expensesError) {
      console.error('Get expenses error:', expensesError)
      return NextResponse.json({ error: 'Failed to fetch expenses' }, { status: 500 })
    }

    // Get splits for all expenses
    const expenseIds = expenses.map((e) => e.id)
    let splits = []

    if (expenseIds.length > 0) {
      const { data: splitsData, error: splitsError } = await supabaseAdmin
        .from('expense_splits')
        .select('id, expense_id, user_id, amount, users(name, email)')
        .in('expense_id', expenseIds)

      if (splitsError) {
        console.error('Get splits error:', splitsError)
      } else {
        splits = splitsData
      }
    }

    const expensesWithSplits = expenses.map((expense) => ({
      id: expense.id,
      description: expense.description,
      amount: expense.amount,
      paid_by: expense.paid_by,
      paid_by_name: expense.users?.name,
      created_by: expense.created_by,
      created_at: expense.created_at,
      splits: splits
        .filter((s) => s.expense_id === expense.id)
        .map((s) => ({
          id: s.id,
          user_id: s.user_id,
          amount: s.amount,
          user_name: s.users?.name,
        })),
    }))

    return NextResponse.json({ expenses: expensesWithSplits })
  } catch (err) {
    console.error('Get expenses error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request, { params }) {
  try {
    const tokenUser = await getUser()
    if (!tokenUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params
    const { description, amount, paid_by, splits } = await request.json()

    if (!description || !amount || !paid_by) {
      return NextResponse.json({ error: 'Description, amount, and payer are required' }, { status: 400 })
    }

    if (isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
      return NextResponse.json({ error: 'Amount must be a positive number' }, { status: 400 })
    }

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

    // Get group members for split calculation
    const { data: members, error: membersError } = await supabaseAdmin
      .from('group_members')
      .select('user_id')
      .eq('group_id', id)

    if (membersError || !members) {
      return NextResponse.json({ error: 'Failed to fetch group members' }, { status: 500 })
    }

    const parsedAmount = parseFloat(amount)

    // Use provided splits or split evenly
    let expenseSplits = splits
    if (!expenseSplits || expenseSplits.length === 0) {
      const splitAmount = parseFloat((parsedAmount / members.length).toFixed(2))
      expenseSplits = members.map((m) => ({
        user_id: m.user_id,
        amount: splitAmount,
      }))
    }

    // Create the expense
    const { data: expense, error: expenseError } = await supabaseAdmin
      .from('expenses')
      .insert({
        group_id: id,
        description: description.trim(),
        amount: parsedAmount,
        paid_by,
        created_by: tokenUser.id,
      })
      .select('id, description, amount, paid_by, created_by, created_at')
      .single()

    if (expenseError) {
      console.error('Create expense error:', expenseError)
      return NextResponse.json({ error: 'Failed to create expense' }, { status: 500 })
    }

    // Create expense splits
    const splitsToInsert = expenseSplits.map((s) => ({
      expense_id: expense.id,
      user_id: s.user_id,
      amount: parseFloat(parseFloat(s.amount).toFixed(2)),
    }))

    const { error: splitsError } = await supabaseAdmin
      .from('expense_splits')
      .insert(splitsToInsert)

    if (splitsError) {
      console.error('Create splits error:', splitsError)
      return NextResponse.json({ error: 'Expense created but failed to create splits' }, { status: 500 })
    }

    return NextResponse.json({ expense }, { status: 201 })
  } catch (err) {
    console.error('Create expense error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
