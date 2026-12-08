/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BACKEND_API_URL: string;
  /** Phone-accessible frontend base URL for guest QR links (FE-4), e.g. http://192.168.0.10:5173. */
  readonly VITE_GUEST_APP_BASE_URL?: string;
}

interface GoogleMapsAPIKey {
  readonly GOOGLE_MAPS_API_KEY: string;
}
