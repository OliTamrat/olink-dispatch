import '../legal.css'
import { LegalDocument } from '@/components/LegalDocument'
import { dispatchPrivacy } from '@/legal/dispatchPrivacy'

export const metadata = {
  title: 'Privacy Policy — Olink Dispatch',
  description: 'Privacy Policy for Olink Dispatch by Olink Technologies LLC.',
}

export default function PrivacyPage() {
  return <LegalDocument blocks={dispatchPrivacy} current="privacy" />
}
