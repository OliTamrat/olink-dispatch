/** @type {import('next').NextConfig} */
const nextConfig = {
  // API_URL is read at runtime by app/api/proxy only. Do not copy it into
  // `env` here: that baked 'http://localhost:8000' into every build without
  // it (Vercel previews), so preview sign-in failed with HTTP 500.
  // Reduce concurrent static page generation to avoid OOM on Windows
  experimental: {
    workerThreads: false,
    cpus: 1,
  },
}

export default nextConfig
