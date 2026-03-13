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
    const { email } = await request.json()

    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 })
    }

    // Verify requesting user is a member of this group
    const { data: requesterMembership } = await supabaseAdmin
      .from('group_members')
      .select('id')
      .eq('group_id', id)
      .eq('user_id', tokenUser.id)
      .single()

    if (!requesterMembership) {
      return NextResponse.json({ error: 'Group not found or access denied' }, { status: 404 })
    }

    // Find user by email
    const { data: userToAdd, error: userError } = await supabaseAdmin
      .from('users')
      .select('id, name, email')
      .eq('email', email.toLowerCase())
      .single()

    if (userError || !userToAdd) {
      return NextResponse.json({ error: 'No user found with that email address' }, { status: 404 })
    }

    // Check if user is already a member
    const { data: existingMember } = await supabaseAdmin
      .from('group_members')
      .select('id')
      .eq('group_id', id)
      .eq('user_id', userToAdd.id)
      .single()

    if (existingMember) {
      return NextResponse.json({ error: 'User is already a member of this group' }, { status: 409 })
    }

    // Add the member
    const { data: member, error: memberError } = await supabaseAdmin
      .from('group_members')
      .insert({ group_id: id, user_id: userToAdd.id })
      .select('id, joined_at')
      .single()

    if (memberError) {
      console.error('Add member error:', memberError)
      return NextResponse.json({ error: 'Failed to add member' }, { status: 500 })
    }

    return NextResponse.json({
      member: {
        id: member.id,
        joined_at: member.joined_at,
        user_id: userToAdd.id,
        name: userToAdd.name,
        email: userToAdd.email,
      },
    }, { status: 201 })
  } catch (err) {
    console.error('Add member error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
