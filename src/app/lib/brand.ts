// Central ClientFable branding. Import from here; do not hardcode the product
// name, logo paths or brand colours in screens.
import symbolNavy from '../assets/brand/symbol-navy.png'
import symbolWhite from '../assets/brand/symbol-white.png'

export const BRAND = {
  name: 'ClientFable',
  shortName: 'ClientFable',
  tagline: 'Admissions CRM',
  description: 'ClientFable helps coaching institutes manage enquiries, counsellors, follow-ups and approved admission answers.',
  colors: {
    navy: '#0C1A30',
    navyDark: '#0A1A30',
    blue: '#2A6ABF',
    blueOnDark: '#4A7FD4',
    blueLightOnDark: '#7FA8E0',
  },
  assets: {
    symbol: symbolNavy,
    symbolWhite,
    symbolOnDark: '/brand/symbol-on-dark.png',
    logoHorizontalLight: '/brand/logo-horizontal-light.svg',
    logoHorizontalDark: '/brand/logo-horizontal-dark.svg',
    logoHorizontalLightPng: '/brand/logo-horizontal-light.png',
    logoHorizontalDarkPng: '/brand/logo-horizontal-dark.png',
    faviconSvg: '/favicon.svg',
    faviconPng: '/brand/favicon-32.png',
    appleTouchIcon: '/brand/apple-touch-icon.png',
    appIcon192: '/brand/app-icon-192.png',
    appIcon512: '/brand/app-icon-512.png',
    manifest: '/manifest.webmanifest',
  },
} as const

export const BRAND_TITLE = `${BRAND.name} · ${BRAND.tagline}`
