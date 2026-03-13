import { NextResponse } from 'next/server'
import { getUser } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase'

export async function POST(request, { params }) {
  try {
    const tokenUser = await getUser()
    if (!tokenUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params
    const { payer_id, payee_id, amount } = await request.json()

    if (!payer_id || !payee_id || !amount) {
      return NextResponse.json({ error: 'payer_id, payee_id, and amount are required' }, { status: 400 })
    }

    if (isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
      return NextResponse.json({ error: 'Amount must be a positive number' }, { status: 400 })
    }

    if (payer_id === payee_id) {
      return NextResponse.json({ error: 'Payer and payee cannot be the same person' }, { status: 400 })
    }

    // Verify requesting user is a member of this group
    const { data: membership } = await supabaseAdmin
      .from('group_members')
      .select('id')
      .eq('group_id', id)
      .eq('user_id', tokenUser.id)
      .single()

    if (!membership) {
      return NextResponse.json({ error: 'Group not found or access denied' }, { status: 404 })
    }

    // Record the settlement
    const { data: settlement, error: settlementError } = await supabaseAdmin
      .from('settlements')
      .insert({
        group_id: id,
        payer_id,
        payee_id,
        amount: parseFloat(parseFloat(amount).toFixed(2)),
      })
      .select('id, payer_id, payee_id, amount, created_at')
      .single()

    if (settlementError) {
      console.error('Create settlement error:', settlementError)
      return NextResponse.json({ error: 'Failed to record settlement' }, { status: 500 })
    }

    return NextResponse.json({ settlement }, { status: 201 })
  } catch (err) {
    console.error('Settle error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
