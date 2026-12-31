import { createContext } from 'react'

export type AuthUser = {
  email: string
  name: string
}

export type AuthContextValue = {
  user: AuthUser | null
  isAuthenticated: boolean
  login: (email: string, password: string) => Promise<AuthUser>
  signup: (name: string, email: string, password: string) => Promise<AuthUser>
  loginWithGoogle: (
    email: string,
    name: string,
    token?: string,
  ) => Promise<AuthUser>
  updateName: (name: string) => Promise<AuthUser>
  changePassword: (
    currentPassword: string,
    nextPassword: string,
  ) => Promise<void>
  logout: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
