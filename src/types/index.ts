import { Feather } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';

export type Collection = {
  id: string;
  title: string;
  description?: string;
  icon: keyof typeof Feather.glyphMap;
  color: string;
  tabColor: string;
  parentId?: string; // undefined = root folder, string = subfolder
};

export type FileItem = DocumentPicker.DocumentPickerAsset;
export type CardlyFile = DocumentPicker.DocumentPickerAsset & { storagePath?: string };

export const FOLDER_COLORS = [
  { color: '#4ECDC4', tabColor: '#3BB78F' },
  { color: '#FFE9A6', tabColor: '#FFD166' },
  { color: '#C1FF9B', tabColor: '#A0D878' },
  { color: '#FF9EBB', tabColor: '#FF6B8B' },
  { color: '#B19BFF', tabColor: '#9370DB' },
  { color: '#FFB347', tabColor: '#FF9F1C' },
  { color: '#7CC6FE', tabColor: '#4EA8DE' },
  { color: '#FF6F61', tabColor: '#E05245' },
  { color: '#E2F89C', tabColor: '#BCE784' },
  { color: '#E2E8F0', tabColor: '#94A3B8' },
];
