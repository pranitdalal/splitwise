import { NextResponse } from 'next/server'
import { getUser } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase'

export async function PUT(request, { params }) {
  try {
    const tokenUser = await getUser()
    if (!tokenUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { expenseId } = await params
    const { description, amount, paid_by, splits } = await request.json()

    if (!description || !amount || !paid_by) {
      return NextResponse.json({ error: 'Description, amount, and payer are required' }, { status: 400 })
    }

    const parsedAmount = parseFloat(amount)
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return NextResponse.json({ error: 'Amount must be a positive number' }, { status: 400 })
    }

    const { data: expense } = await supabaseAdmin
      .from('expenses')
      .select('id, group_id')
      .eq('id', expenseId)
      .single()

    if (!expense) return NextResponse.json({ error: 'Expense not found' }, { status: 404 })

    const { data: membership } = await supabaseAdmin
      .from('group_members')
      .select('id')
      .eq('group_id', expense.group_id)
      .eq('user_id', tokenUser.id)
      .single()

    if (!membership) return NextResponse.json({ error: 'Access denied' }, { status: 403 })

    const { error: updateError } = await supabaseAdmin
      .from('expenses')
      .update({ description: description.trim(), amount: parsedAmount, paid_by })
      .eq('id', expenseId)

    if (updateError) {
      console.error('Update expense error:', updateError)
      return NextResponse.json({ error: 'Failed to update expense' }, { status: 500 })
    }

    await supabaseAdmin.from('expense_splits').delete().eq('expense_id', expenseId)

    let expenseSplits = splits
    if (!expenseSplits || expenseSplits.length === 0) {
      const { data: members } = await supabaseAdmin
        .from('group_members')
        .select('user_id')
        .eq('group_id', expense.group_id)
      const splitAmount = parseFloat((parsedAmount / members.length).toFixed(2))
      expenseSplits = members.map((m) => ({ user_id: m.user_id, amount: splitAmount }))
    }

    const { error: splitsError } = await supabaseAdmin
      .from('expense_splits')
      .insert(expenseSplits.map((s) => ({
        expense_id: expenseId,
        user_id: s.user_id,
        amount: parseFloat(parseFloat(s.amount).toFixed(2)),
      })))

    if (splitsError) {
      console.error('Update splits error:', splitsError)
      return NextResponse.json({ error: 'Expense updated but failed to update splits' }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('Update expense error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request, { params }) {
  try {
    const tokenUser = await getUser()
    if (!tokenUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { expenseId } = await params

    const { data: expense } = await supabaseAdmin
      .from('expenses')
      .select('id, group_id')
      .eq('id', expenseId)
      .single()

    if (!expense) return NextResponse.json({ error: 'Expense not found' }, { status: 404 })

    const { data: membership } = await supabaseAdmin
      .from('group_members')
      .select('id')
      .eq('group_id', expense.group_id)
      .eq('user_id', tokenUser.id)
      .single()

    if (!membership) return NextResponse.json({ error: 'Access denied' }, { status: 403 })

    const { error } = await supabaseAdmin.from('expenses').delete().eq('id', expenseId)

    if (error) {
      console.error('Delete expense error:', error)
      return NextResponse.json({ error: 'Failed to delete expense' }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('Delete expense error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
