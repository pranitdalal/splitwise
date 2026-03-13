'use client'

import { useState, useEffect, use } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/app/context/AuthContext'

export default function GroupPage({ params }) {
  const { id } = use(params)
  const { user, loading, logout } = useAuth()
  const router = useRouter()

  const [group, setGroup] = useState(null)
  const [expenses, setExpenses] = useState([])
  const [balances, setBalances] = useState({ debts: [], user_balances: [] })
  const [loadingGroup, setLoadingGroup] = useState(true)
  const [activeTab, setActiveTab] = useState('expenses')

  // Add member state
  const [memberEmail, setMemberEmail] = useState('')
  const [addingMember, setAddingMember] = useState(false)
  const [memberError, setMemberError] = useState('')
  const [memberSuccess, setMemberSuccess] = useState('')

  // Expense modal state
  const [showExpenseModal, setShowExpenseModal] = useState(false)
  const [editingExpense, setEditingExpense] = useState(null)
  const [expenseForm, setExpenseForm] = useState({ description: '', amount: '', paid_by: '' })
  const [splitMode, setSplitMode] = useState('equal')
  const [customSplits, setCustomSplits] = useState({})
  const [savingExpense, setSavingExpense] = useState(false)
  const [expenseError, setExpenseError] = useState('')

  // Settle state
  const [showSettleModal, setShowSettleModal] = useState(false)
  const [settleData, setSettleData] = useState({ payer_id: '', payee_id: '', amount: '' })
  const [settling, setSettling] = useState(false)
  const [settleError, setSettleError] = useState('')

  useEffect(() => {
    if (!loading && !user) router.push('/login')
  }, [user, loading, router])

  useEffect(() => {
    if (user && id) fetchGroupData()
  }, [user, id])

  async function fetchGroupData() {
    setLoadingGroup(true)
    try {
      const [groupRes, expensesRes, balancesRes] = await Promise.all([
        fetch(`/api/groups/${id}`),
        fetch(`/api/groups/${id}/expenses`),
        fetch(`/api/groups/${id}/balances`),
      ])

      if (groupRes.status === 404 || groupRes.status === 401) {
        router.push('/dashboard')
        return
      }

      if (groupRes.ok) {
        const groupData = await groupRes.json()
        setGroup(groupData.group)
      }
      if (expensesRes.ok) {
        const expData = await expensesRes.json()
        setExpenses(expData.expenses || [])
      }
      if (balancesRes.ok) {
        const balData = await balancesRes.json()
        setBalances(balData)
      }
    } catch (err) {
      console.error('Failed to fetch group data:', err)
    } finally {
      setLoadingGroup(false)
    }
  }

  function openAddExpenseModal() {
    setEditingExpense(null)
    setExpenseForm({ description: '', amount: '', paid_by: user.id })
    setSplitMode('equal')
    setCustomSplits({})
    setExpenseError('')
    setShowExpenseModal(true)
  }

  function openEditExpenseModal(expense) {
    setEditingExpense(expense)
    setExpenseForm({
      description: expense.description,
      amount: parseFloat(expense.amount).toString(),
      paid_by: expense.paid_by,
    })

    if (expense.splits && expense.splits.length > 0) {
      const splits = {}
      expense.splits.forEach((s) => { splits[s.user_id] = parseFloat(s.amount).toString() })
      setCustomSplits(splits)

      const memberCount = group?.members?.length || 1
      const equalShare = parseFloat((parseFloat(expense.amount) / memberCount).toFixed(2))
      const isEqual = expense.splits.every((s) => Math.abs(parseFloat(s.amount) - equalShare) < 0.02)
      setSplitMode(isEqual ? 'equal' : 'custom')
    } else {
      setSplitMode('equal')
      setCustomSplits({})
    }

    setExpenseError('')
    setShowExpenseModal(true)
  }

  function handleSplitModeChange(mode) {
    setSplitMode(mode)
    if (mode === 'custom' && group?.members) {
      const total = parseFloat(expenseForm.amount) || 0
      const evenShare = total > 0 ? parseFloat((total / group.members.length).toFixed(2)) : 0
      const splits = {}
      group.members.forEach((m) => { splits[m.user_id] = evenShare > 0 ? evenShare.toString() : '' })
      setCustomSplits(splits)
    }
  }

  function getCustomSplitRemaining() {
    const total = parseFloat(expenseForm.amount) || 0
    const sumSplits = Object.values(customSplits).reduce((sum, v) => sum + (parseFloat(v) || 0), 0)
    return parseFloat((total - sumSplits).toFixed(2))
  }

  async function handleSaveExpense(e) {
    e.preventDefault()
    setExpenseError('')

    if (splitMode === 'custom') {
      const total = parseFloat(expenseForm.amount)
      const remaining = getCustomSplitRemaining()
      if (Math.abs(remaining) > 0.01) {
        setExpenseError(`Split amounts must add up to ₹${total.toFixed(2)}. Remaining: ₹${remaining.toFixed(2)}`)
        return
      }
    }

    setSavingExpense(true)

    const splitsPayload = splitMode === 'custom'
      ? Object.entries(customSplits)
          .filter(([, v]) => parseFloat(v) > 0)
          .map(([user_id, amount]) => ({ user_id, amount: parseFloat(amount) }))
      : []

    const url = editingExpense
      ? `/api/expenses/${editingExpense.id}`
      : `/api/groups/${id}/expenses`
    const method = editingExpense ? 'PUT' : 'POST'

    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: expenseForm.description,
          amount: parseFloat(expenseForm.amount),
          paid_by: expenseForm.paid_by,
          splits: splitsPayload,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        setExpenseError(data.error || 'Failed to save expense')
        return
      }

      setShowExpenseModal(false)
      setEditingExpense(null)
      setExpenseForm({ description: '', amount: '', paid_by: user.id })
      setSplitMode('equal')
      setCustomSplits({})
      fetchGroupData()
    } catch {
      setExpenseError('Failed to save expense. Please try again.')
    } finally {
      setSavingExpense(false)
    }
  }

  async function handleDeleteExpense(expenseId) {
    if (!confirm('Delete this expense? This cannot be undone.')) return
    try {
      const res = await fetch(`/api/expenses/${expenseId}`, { method: 'DELETE' })
      if (res.ok) fetchGroupData()
    } catch (err) {
      console.error('Delete expense error:', err)
    }
  }

  async function handleAddMember(e) {
    e.preventDefault()
    setMemberError('')
    setMemberSuccess('')
    setAddingMember(true)

    try {
      const res = await fetch(`/api/groups/${id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: memberEmail }),
      })

      const data = await res.json()
      if (!res.ok) {
        setMemberError(data.error || 'Failed to add member')
        return
      }

      setMemberSuccess(`${data.member.name} has been added to the group!`)
      setMemberEmail('')
      fetchGroupData()
    } catch {
      setMemberError('Failed to add member. Please try again.')
    } finally {
      setAddingMember(false)
    }
  }

  function openSettleModal(debt) {
    setSettleData({
      payer_id: debt.from_user.id,
      payee_id: debt.to_user.id,
      amount: debt.amount.toFixed(2),
    })
    setSettleError('')
    setShowSettleModal(true)
  }

  async function handleSettle(e) {
    e.preventDefault()
    setSettleError('')
    setSettling(true)

    try {
      const res = await fetch(`/api/groups/${id}/settle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payer_id: settleData.payer_id,
          payee_id: settleData.payee_id,
          amount: parseFloat(settleData.amount),
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        setSettleError(data.error || 'Failed to record settlement')
        return
      }

      setShowSettleModal(false)
      fetchGroupData()
    } catch {
      setSettleError('Failed to record settlement. Please try again.')
    } finally {
      setSettling(false)
    }
  }

  if (loading || loadingGroup) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-gray-500">Loading...</div>
      </div>
    )
  }

  if (!user || !group) return null

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Navigation */}
      <nav className="bg-white border-b border-gray-200 px-4 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/dashboard" className="text-gray-400 hover:text-gray-600 transition-colors">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Link>
            <h1 className="text-xl font-bold text-gray-900">{group.name}</h1>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-sm text-gray-600 hidden sm:block">
              <span className="font-medium text-gray-900">{user.name}</span>
            </span>
            <button
              onClick={logout}
              className="text-sm text-gray-500 hover:text-gray-700 font-medium transition-colors"
            >
              Logout
            </button>
          </div>
        </div>
      </nav>

      {/* Tabs */}
      <div className="bg-white border-b border-gray-200">
        <div className="max-w-4xl mx-auto px-4">
          <div className="flex gap-0">
            {['expenses', 'members', 'balances'].map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-6 py-3 text-sm font-medium capitalize border-b-2 transition-colors ${
                  activeTab === tab
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 py-6">

        {/* EXPENSES TAB */}
        {activeTab === 'expenses' && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Expenses</h2>
              <button
                onClick={openAddExpenseModal}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
              >
                + Add Expense
              </button>
            </div>

            {expenses.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
                <div className="text-3xl mb-2">💸</div>
                <h3 className="font-medium text-gray-900 mb-1">No expenses yet</h3>
                <p className="text-sm text-gray-500">Add an expense to start tracking who owes what.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {expenses.map((expense) => (
                  <div key={expense.id} className="bg-white rounded-xl border border-gray-200 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-gray-900">{expense.description}</p>
                        <p className="text-sm text-gray-500 mt-0.5">
                          Paid by <span className="font-medium">{expense.paid_by_name}</span>
                          {' · '}
                          {new Date(expense.created_at).toLocaleDateString('en-IN')}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0">
                        <div className="text-right">
                          <p className="text-lg font-semibold text-gray-900">
                            ₹{parseFloat(expense.amount).toFixed(2)}
                          </p>
                          <p className="text-xs text-gray-500">
                            {expense.splits.length} split{expense.splits.length !== 1 ? 's' : ''}
                          </p>
                        </div>
                        <div className="flex flex-col gap-1">
                          <button
                            onClick={() => openEditExpenseModal(expense)}
                            className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Edit expense"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                          </button>
                          <button
                            onClick={() => handleDeleteExpense(expense.id)}
                            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Delete expense"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    </div>
                    {expense.splits.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap gap-2">
                        {expense.splits.map((split) => (
                          <span
                            key={split.id}
                            className="text-xs bg-gray-100 text-gray-600 px-2 py-1 rounded-full"
                          >
                            {split.user_name}: ₹{parseFloat(split.amount).toFixed(2)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* MEMBERS TAB */}
        {activeTab === 'members' && (
          <div>
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Members ({group.members?.length || 0})</h2>

            <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
              <h3 className="font-medium text-gray-900 mb-3">Add a member</h3>

              {memberError && (
                <div className="mb-3 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                  {memberError}
                </div>
              )}
              {memberSuccess && (
                <div className="mb-3 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
                  {memberSuccess}
                </div>
              )}

              <form onSubmit={handleAddMember} className="flex gap-3">
                <input
                  type="email"
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  required
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-gray-900 text-sm"
                  placeholder="friend@example.com"
                />
                <button
                  type="submit"
                  disabled={addingMember || !memberEmail.trim()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
                >
                  {addingMember ? 'Adding...' : 'Add Member'}
                </button>
              </form>
            </div>

            <div className="space-y-2">
              {(group.members || []).map((member) => (
                <div
                  key={member.id}
                  className="bg-white rounded-xl border border-gray-200 p-4 flex items-center gap-3"
                >
                  <div className="w-9 h-9 bg-blue-100 rounded-full flex items-center justify-center text-blue-700 font-semibold text-sm flex-shrink-0">
                    {member.name.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <p className="font-medium text-gray-900">
                      {member.name}
                      {member.user_id === user.id && (
                        <span className="ml-2 text-xs text-blue-600 font-normal">(you)</span>
                      )}
                    </p>
                    <p className="text-sm text-gray-500">{member.email}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* BALANCES TAB */}
        {activeTab === 'balances' && (
          <div>
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Balances</h2>

            {balances.user_balances && balances.user_balances.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-5">
                {balances.user_balances.map((ub) => (
                  <div key={ub.user.id} className="bg-white rounded-xl border border-gray-200 p-4">
                    <p className="text-sm text-gray-600 truncate">{ub.user.name}</p>
                    <p className={`text-lg font-semibold mt-1 ${
                      ub.net > 0 ? 'text-green-600' : ub.net < 0 ? 'text-red-600' : 'text-gray-500'
                    }`}>
                      {ub.net > 0 ? '+' : ''}₹{Math.abs(ub.net).toFixed(2)}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {ub.net > 0 ? 'gets back' : ub.net < 0 ? 'owes' : 'settled up'}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <h3 className="font-medium text-gray-900 mb-3">Who owes whom</h3>

            {balances.debts && balances.debts.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
                <div className="text-3xl mb-2">✅</div>
                <h3 className="font-medium text-gray-900 mb-1">All settled up!</h3>
                <p className="text-sm text-gray-500">Everyone is even. No debts to settle.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {(balances.debts || []).map((debt, i) => (
                  <div key={i} className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 bg-red-100 rounded-full flex items-center justify-center text-red-600 font-semibold text-sm flex-shrink-0">
                        {debt.from_user.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm text-gray-700">
                          <span className="font-semibold">{debt.from_user.name}</span>
                          <span className="mx-1 text-gray-400">owes</span>
                          <span className="font-semibold">{debt.to_user.name}</span>
                        </p>
                        <p className="text-lg font-bold text-red-600">₹{debt.amount.toFixed(2)}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => openSettleModal(debt)}
                      className="px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white text-sm font-medium rounded-lg transition-colors"
                    >
                      Settle
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Add / Edit Expense Modal */}
      {showExpenseModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">
              {editingExpense ? 'Edit Expense' : 'Add Expense'}
            </h3>

            {expenseError && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                {expenseError}
              </div>
            )}

            <form onSubmit={handleSaveExpense} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <input
                  type="text"
                  value={expenseForm.description}
                  onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })}
                  required
                  autoFocus
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900"
                  placeholder="e.g. Dinner, Groceries"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Amount (₹)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={expenseForm.amount}
                    onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                    required
                    className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900"
                    placeholder="0.00"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Paid by</label>
                <select
                  value={expenseForm.paid_by}
                  onChange={(e) => setExpenseForm({ ...expenseForm, paid_by: e.target.value })}
                  required
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 bg-white"
                >
                  {(group.members || []).map((member) => (
                    <option key={member.user_id} value={member.user_id}>
                      {member.name}{member.user_id === user.id ? ' (you)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Split mode toggle */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Split</label>
                <div className="flex rounded-lg border border-gray-300 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => handleSplitModeChange('equal')}
                    className={`flex-1 py-2 text-sm font-medium transition-colors ${
                      splitMode === 'equal'
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Equal
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSplitModeChange('custom')}
                    className={`flex-1 py-2 text-sm font-medium transition-colors border-l border-gray-300 ${
                      splitMode === 'custom'
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Custom
                  </button>
                </div>
              </div>

              {splitMode === 'equal' && group.members && (
                <p className="text-xs text-gray-500">
                  ₹{expenseForm.amount
                    ? (parseFloat(expenseForm.amount) / group.members.length).toFixed(2)
                    : '0.00'} each · split evenly among {group.members.length} members
                </p>
              )}

              {splitMode === 'custom' && group.members && (
                <div>
                  <div className="space-y-2">
                    {group.members.map((member) => (
                      <div key={member.user_id} className="flex items-center gap-3">
                        <span className="text-sm text-gray-700 flex-1 truncate">
                          {member.name}
                          {member.user_id === user.id && (
                            <span className="ml-1 text-xs text-blue-600">(you)</span>
                          )}
                        </span>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500 text-sm">₹</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={customSplits[member.user_id] || ''}
                            onChange={(e) =>
                              setCustomSplits((prev) => ({ ...prev, [member.user_id]: e.target.value }))
                            }
                            className="w-28 pl-7 pr-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900"
                            placeholder="0.00"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {(() => {
                    const remaining = getCustomSplitRemaining()
                    const isBalanced = Math.abs(remaining) < 0.01
                    return (
                      <div className={`mt-2 text-sm font-medium ${isBalanced ? 'text-green-600' : 'text-amber-600'}`}>
                        {isBalanced
                          ? '✓ Splits add up correctly'
                          : `Remaining: ₹${remaining.toFixed(2)}`}
                      </div>
                    )
                  })()}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => { setShowExpenseModal(false); setEditingExpense(null) }}
                  className="flex-1 py-2 px-4 border border-gray-300 text-gray-700 font-medium rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingExpense}
                  className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-medium rounded-lg transition-colors"
                >
                  {savingExpense
                    ? 'Saving...'
                    : editingExpense ? 'Save Changes' : 'Add Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Settle Modal */}
      {showSettleModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold text-gray-900 mb-1">Record Settlement</h3>
            <p className="text-sm text-gray-500 mb-4">
              Confirm the payment amount below.
            </p>

            {settleError && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                {settleError}
              </div>
            )}

            {(() => {
              const payer = (group.members || []).find((m) => m.user_id === settleData.payer_id)
              const payee = (group.members || []).find((m) => m.user_id === settleData.payee_id)
              return (
                <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-lg text-blue-800 text-sm">
                  <strong>{payer?.name}</strong> pays <strong>{payee?.name}</strong>
                </div>
              )
            })()}

            <form onSubmit={handleSettle} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Amount (₹)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={settleData.amount}
                    onChange={(e) => setSettleData({ ...settleData, amount: e.target.value })}
                    required
                    className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900"
                  />
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => { setShowSettleModal(false); setSettleError('') }}
                  className="flex-1 py-2 px-4 border border-gray-300 text-gray-700 font-medium rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={settling}
                  className="flex-1 py-2 px-4 bg-green-600 hover:bg-green-700 disabled:bg-green-400 text-white font-medium rounded-lg transition-colors"
                >
                  {settling ? 'Recording...' : 'Confirm Settlement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
