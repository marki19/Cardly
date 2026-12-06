import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { logger } from '../utils/logger';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    logger.error('[ErrorBoundary]', error, info?.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <View style={styles.container}>
        <View style={styles.cardWrap}>
          <View style={styles.shadow} />
          <View style={styles.card}>
            <View style={styles.badge}>
              <Feather name="alert-triangle" size={26} color="#000" />
            </View>
            <Text style={styles.title}>Something went wrong</Text>
            <Text style={styles.message} numberOfLines={4}>
              {this.state.message}
            </Text>
            <View style={styles.btnWrap}>
              <View style={styles.btnShadow} />
              <Pressable
                style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
                onPress={this.handleReset}
              >
                <Text style={styles.btnText}>Reload Screen</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFDF9',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  cardWrap: {
    width: '100%',
    maxWidth: 380,
    position: 'relative',
  },
  shadow: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: -6,
    bottom: -6,
    backgroundColor: '#000',
    borderRadius: 18,
  },
  card: {
    backgroundColor: '#FFFDF9',
    borderWidth: 4,
    borderColor: '#000',
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
  },
  badge: {
    width: 56,
    height: 56,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: '#000',
    backgroundColor: '#FFD166',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 20,
    fontWeight: '900',
    color: '#000',
    marginBottom: 8,
  },
  message: {
    fontSize: 13,
    fontWeight: '600',
    color: '#555',
    textAlign: 'center',
    marginBottom: 20,
  },
  btnWrap: {
    width: '100%',
    position: 'relative',
  },
  btnShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: -4,
    bottom: -4,
    backgroundColor: '#000',
    borderRadius: 12,
  },
  btn: {
    backgroundColor: '#4ECDC4',
    borderWidth: 3.5,
    borderColor: '#000',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnText: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000',
  },
  pressed: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
});
