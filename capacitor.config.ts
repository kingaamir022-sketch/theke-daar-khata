import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.thekedarkhata.app',
  appName: 'Theke Daar Khata',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
};

export default config;
