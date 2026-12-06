// Side-effect import: must stay first so the React DevTools hook is installed
// before react-dom initializes. No-op on native.
import './src/devtools/reactDevtools';

import { Platform } from 'react-native';
import { registerRootComponent } from 'expo';
import { registerWidgetTaskHandler } from 'react-native-android-widget';

import App from './App';
import { widgetTaskHandler } from './src/widgets/widgetTaskHandler';

// Web only: point the tab icon at a Cardly-branded PNG with a version query.
// Browsers cache /favicon.ico per origin, so a stale icon from another project
// on localhost:8081 could otherwise keep showing up after the favicon changed.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const setIcon = (rel: string, href: string) => {
    let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!link) {
      link = document.createElement('link');
      link.rel = rel;
      document.head.appendChild(link);
    }
    link.href = href;
  };

  setIcon('icon', '/favicon-cardly.png?v=2');
  setIcon('apple-touch-icon', '/favicon-cardly.png?v=2');
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
if (Platform.OS === 'android') {
  registerWidgetTaskHandler(widgetTaskHandler);
}
