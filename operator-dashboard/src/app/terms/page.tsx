import '../legal.css'
import { LegalDocument } from '@/components/LegalDocument'
import { dispatchTerms } from '@/legal/dispatchTerms'

export const metadata = {
  title: 'Terms of Service — Olink Dispatch',
  description: 'Terms of Service for Olink Dispatch by Olink Technologies LLC, also the end-user licence for the Olink Dispatch and Olink Driver apps.',
}

export default function TermsPage() {
  return <LegalDocument blocks={dispatchTerms} current="terms" />
}
