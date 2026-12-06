import React from 'react';
import { Image, StyleSheet, View } from 'react-native';

// Brand splash shown while the session loads. Expo Go cannot render the
// configured native splash (SDK 52+ shows the app icon instead), so this is
// what gives Expo Go the real Cardly splash.
export function BrandSplash() {
  return (
    <View style={styles.container}>
      <Image
        source={require('../../assets/splash.png')}
        style={styles.logo}
        resizeMode="contain"
        accessibilityRole="image"
        accessibilityLabel="Cardly"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFDF9',
  },
  logo: {
    width: '80%',
    maxWidth: 420,
    aspectRatio: 1,
  },
});
