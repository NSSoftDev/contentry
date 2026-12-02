'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getToken } from '../client/api.js';

/** "/" → entries (or sign-in). */
export default function Home() {
  const router = useRouter();
  useEffect(() => {
    router.replace(getToken() ? '/entries/' : '/login/');
  }, [router]);
  return null;
}
