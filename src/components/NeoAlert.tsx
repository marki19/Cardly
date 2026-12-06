import React from 'react';
import { StyleSheet, View, Text, Modal, Pressable } from 'react-native';
import { useSettings } from '../context/SettingsContext';
import { Feather } from '@expo/vector-icons';

export interface NeoAlertButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
}

interface NeoAlertProps {
  visible: boolean;
  title: string;
  message: string;
  buttons?: NeoAlertButton[];
  onDismiss: () => void;
}

export const NeoAlert: React.FC<NeoAlertProps> = ({ visible, title, message, buttons, onDismiss }) => {
  const { currentTheme: theme } = useSettings();

  const handlePress = (btn: NeoAlertButton) => {
    if (btn.onPress) btn.onPress();
    onDismiss();
  };

  const defaultButtons: NeoAlertButton[] = [{ text: 'OK', onPress: onDismiss }];
  const actionButtons = buttons && buttons.length > 0 ? buttons : defaultButtons;

  if (!visible) return null;

  return (
    <Modal transparent animationType="fade" visible={visible} onRequestClose={onDismiss}>
      <View style={styles.overlay}>
        <View style={[styles.alertBox, { backgroundColor: theme.primary, borderColor: theme.border }]}>
          
          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            <View style={[styles.iconWrapper, { backgroundColor: '#FFD580', borderColor: theme.border }]}>
              <Feather name="alert-circle" size={18} color={theme.text} />
            </View>
            <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
          </View>
          
          <View style={styles.body}>
            <Text style={[styles.message, { color: theme.text }]}>{message}</Text>
          </View>

          <View style={[styles.footer, { borderTopColor: theme.border }]}>
            {actionButtons.map((btn, idx) => {
              const isCancel = btn.style === 'cancel';
              const isDestructive = btn.style === 'destructive';
              const bgColor = isDestructive ? '#FF3B30' : isCancel ? '#F2F2F7' : '#B8E986';
              const textColor = isDestructive ? '#FFF' : theme.text;
              return (
                <View key={idx} style={[styles.btnWrapper, { flex: 1 }]}>
                  <View style={[styles.btnShadow, { backgroundColor: theme.border }]} />
                  <Pressable
                    style={({ pressed }) => [styles.btn, { backgroundColor: bgColor, borderColor: theme.border }, pressed && styles.btnPressed]}
                    onPress={() => handlePress(btn)}
                  >
                    <Text style={[styles.btnText, { color: textColor }]}>{btn.text}</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>

        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  alertBox: { width: '100%', maxWidth: 320, borderWidth: 3, borderRadius: 16, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 2.5, gap: 10 },
  iconWrapper: { width: 32, height: 32, borderRadius: 16, borderWidth: 2.5, justifyContent: 'center', alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '900', flex: 1 },
  body: { paddingHorizontal: 14, paddingVertical: 14, justifyContent: 'center' },
  message: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
  footer: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: 2.5, gap: 10, backgroundColor: 'rgba(0,0,0,0.02)' },
  btnWrapper: { position: 'relative' },
  btnShadow: { position: 'absolute', top: 3, left: 3, right: -3, bottom: -3, borderRadius: 10 },
  btn: { height: 40, borderWidth: 2.5, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14 },
  btnText: { fontSize: 14, fontWeight: '900' },
  btnPressed: { transform: [{ translateX: 2 }, { translateY: 2 }] }
});
