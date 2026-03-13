import { NextResponse } from 'next/server'

export function middleware(request) {
  const { pathname } = request.nextUrl

  // Protected routes
  const isProtected =
    pathname.startsWith('/dashboard') || pathname.startsWith('/groups')

  if (!isProtected) {
    return NextResponse.next()
  }

  const token = request.cookies.get('token')?.value

  if (!token) {
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('redirect', pathname)
    return NextResponse.redirect(loginUrl)
  }

  // Basic check: JWT has 3 parts separated by dots
  // Full verification happens in each API route via getUser()
  const parts = token.split('.')
  if (parts.length !== 3) {
    const loginUrl = new URL('/login', request.url)
    return NextResponse.redirect(loginUrl)
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/dashboard/:path*', '/groups/:path*'],
}
