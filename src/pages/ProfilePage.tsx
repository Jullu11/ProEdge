import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../context/useAuth'
import { useProfile } from '../context/useProfile'

export function ProfilePage() {
  const navigate = useNavigate()
  const { user, updateName, changePassword, logout } = useAuth()
  const { profile, setProfile } = useProfile()

  const [name, setName] = useState(user?.name ?? profile.name)
  const [currentPassword, setCurrentPassword] = useState('')
  const [nextPassword, setNextPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [nameNote, setNameNote] = useState<string | null>(null)
  const [passwordNote, setPasswordNote] = useState<string | null>(null)
  const [nameError, setNameError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [savingName, setSavingName] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)

  const onSaveName = async (e: FormEvent) => {
    e.preventDefault()
    setNameError(null)
    setNameNote(null)
    setSavingName(true)
    try {
      const next = await updateName(name)
      setProfile({ name: next.name })
      setNameNote('Username updated.')
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Could not update name.')
    } finally {
      setSavingName(false)
    }
  }

  const onSavePassword = async (e: FormEvent) => {
    e.preventDefault()
    setPasswordError(null)
    setPasswordNote(null)
    if (nextPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.')
      return
    }
    setSavingPassword(true)
    try {
      await changePassword(currentPassword, nextPassword)
      setCurrentPassword('')
      setNextPassword('')
      setConfirmPassword('')
      setPasswordNote('Password updated.')
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : 'Could not update password.',
      )
    } finally {
      setSavingPassword(false)
    }
  }

  return (
    <AppShell active="profile">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="onboarding-serif text-3xl font-semibold tracking-tight text-[#2c2825] sm:text-4xl">
          Profile
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#7a6e66]">
          Update your username or password, or log out of ProEdge.
        </p>
        {user?.email ? (
          <p className="mt-2 text-sm text-[#5f7f6a]">{user.email}</p>
        ) : null}

        <form
          onSubmit={(e) => void onSaveName(e)}
          className="mt-8 rounded-2xl border border-white/40 bg-white/25 p-6 shadow-[0_8px_32px_rgba(31,38,135,0.15)] backdrop-blur-xl"
        >
          <h2 className="text-sm font-semibold text-[#5a4f47]">Username</h2>
          <label htmlFor="profile-name" className="sr-only">
            Username
          </label>
          <input
            id="profile-name"
            className="onboarding-input mt-3"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
          />
          {nameError ? (
            <p className="mt-3 text-sm text-[#9d4e36]">{nameError}</p>
          ) : null}
          {nameNote ? (
            <p className="mt-3 text-sm text-[#2d4a32]">{nameNote}</p>
          ) : null}
          <button
            type="submit"
            disabled={savingName}
            className="mt-4 rounded-full bg-[#2c2825] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {savingName ? 'Saving…' : 'Save username'}
          </button>
        </form>

        <form
          onSubmit={(e) => void onSavePassword(e)}
          className="mt-5 rounded-2xl border border-white/40 bg-white/25 p-6 shadow-[0_8px_32px_rgba(31,38,135,0.15)] backdrop-blur-xl"
        >
          <h2 className="text-sm font-semibold text-[#5a4f47]">Password</h2>
          <input
            type="password"
            className="onboarding-input mt-3"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            autoComplete="current-password"
          />
          <input
            type="password"
            className="onboarding-input mt-3"
            value={nextPassword}
            onChange={(e) => setNextPassword(e.target.value)}
            placeholder="New password"
            autoComplete="new-password"
            minLength={6}
            required
          />
          <input
            type="password"
            className="onboarding-input mt-3"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm new password"
            autoComplete="new-password"
            minLength={6}
            required
          />
          {passwordError ? (
            <p className="mt-3 text-sm text-[#9d4e36]">{passwordError}</p>
          ) : null}
          {passwordNote ? (
            <p className="mt-3 text-sm text-[#2d4a32]">{passwordNote}</p>
          ) : null}
          <button
            type="submit"
            disabled={savingPassword}
            className="mt-4 rounded-full bg-[#2c2825] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {savingPassword ? 'Saving…' : 'Change password'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            logout()
            navigate('/login', { replace: true })
          }}
          className="mt-6 w-full rounded-full border border-[#d4c9be] bg-white px-5 py-3 text-sm font-semibold text-[#2c2825] transition hover:bg-[#faf7f3]"
        >
          Log out
        </button>
      </div>
    </AppShell>
  )
}
