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

    // Get group details
    const { data: group, error: groupError } = await supabaseAdmin
      .from('groups')
      .select('id, name, created_by, created_at')
      .eq('id', id)
      .single()

    if (groupError || !group) {
      return NextResponse.json({ error: 'Group not found' }, { status: 404 })
    }

    // Get group members with user details
    const { data: members, error: membersError } = await supabaseAdmin
      .from('group_members')
      .select('id, joined_at, user_id, users(id, name, email)')
      .eq('group_id', id)

    if (membersError) {
      return NextResponse.json({ error: 'Failed to fetch members' }, { status: 500 })
    }

    return NextResponse.json({
      group: {
        ...group,
        members: members.map((m) => ({
          id: m.id,
          joined_at: m.joined_at,
          user_id: m.user_id,
          name: m.users.name,
          email: m.users.email,
        })),
      },
    })
  } catch (err) {
    console.error('Get group error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
