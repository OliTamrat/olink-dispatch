/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    API_URL: process.env.API_URL || 'http://localhost:8000',
  },
  // Reduce concurrent static page generation to avoid OOM on Windows
  experimental: {
    workerThreads: false,
    cpus: 1,
  },
}

export default nextConfig
