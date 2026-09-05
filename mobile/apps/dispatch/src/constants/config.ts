import Constants from 'expo-constants';

const extra = Constants.expoConfig?.extra ?? {};

export const config = {
  API_BASE_URL: (extra.API_BASE_URL as string) || 'https://olink-dispatch-api-77787515848.us-east1.run.app',
};
