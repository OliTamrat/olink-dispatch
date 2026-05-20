/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    API_URL: process.env.API_URL || 'http://localhost:8000',
  },
  // Windows OOM fix
  experimental: {
    workerThreads: false,
    cpus: 1,
  },
}

export default nextConfig
