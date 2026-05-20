'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

export default function Root() {
  const router = useRouter()
  useEffect(() => {
    const token = localStorage.getItem('driver_token')
    router.replace(token ? '/home' : '/login')
  }, [router])
  return null
}
