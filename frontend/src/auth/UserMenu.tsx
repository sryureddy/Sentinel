import { buttonClass } from '../components/styles.ts'
import { ROLE_LABELS, useSession } from './session-context.ts'

/** Current user and sign-out, shown in the app layout. */
export function UserMenu() {
  const { user, signOut } = useSession()
  if (user === null) return null

  return (
    <div className="space-y-2">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium" title={user.email}>
          {user.email}
        </p>
        <p className="text-xs text-muted">{ROLE_LABELS[user.role] ?? user.role}</p>
      </div>
      <button type="button" onClick={signOut} className={`${buttonClass} w-full`}>
        Sign out
      </button>
    </div>
  )
}
