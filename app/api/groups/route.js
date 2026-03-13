import { NextResponse } from 'next/server'
import { getUser } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase'

export async function GET() {
  try {
    const tokenUser = await getUser()
    if (!tokenUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Get all groups where user is a member
    const { data: memberships, error: memberError } = await supabaseAdmin
      .from('group_members')
      .select('group_id')
      .eq('user_id', tokenUser.id)

    if (memberError) {
      return NextResponse.json({ error: 'Failed to fetch groups' }, { status: 500 })
    }

    if (!memberships || memberships.length === 0) {
      return NextResponse.json({ groups: [] })
    }

    const groupIds = memberships.map((m) => m.group_id)

    const { data: groups, error: groupError } = await supabaseAdmin
      .from('groups')
      .select('id, name, created_by, created_at')
      .in('id', groupIds)
      .order('created_at', { ascending: false })

    if (groupError) {
      return NextResponse.json({ error: 'Failed to fetch groups' }, { status: 500 })
    }

    return NextResponse.json({ groups })
  } catch (err) {
    console.error('Get groups error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const tokenUser = await getUser()
    if (!tokenUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { name } = await request.json()

    if (!name || name.trim() === '') {
      return NextResponse.json({ error: 'Group name is required' }, { status: 400 })
    }

    // Create the group
    const { data: group, error: groupError } = await supabaseAdmin
      .from('groups')
      .insert({ name: name.trim(), created_by: tokenUser.id })
      .select('id, name, created_by, created_at')
      .single()

    if (groupError) {
      console.error('Create group error:', groupError)
      return NextResponse.json({ error: 'Failed to create group' }, { status: 500 })
    }

    // Add creator as a member
    const { error: memberError } = await supabaseAdmin
      .from('group_members')
      .insert({ group_id: group.id, user_id: tokenUser.id })

    if (memberError) {
      console.error('Add member error:', memberError)
      return NextResponse.json({ error: 'Group created but failed to add member' }, { status: 500 })
    }

    return NextResponse.json({ group }, { status: 201 })
  } catch (err) {
    console.error('Create group error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
