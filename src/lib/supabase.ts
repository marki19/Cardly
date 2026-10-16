import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://shjjqllwwqacjuszrlkw.supabase.co';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNoampxbGx3d3FhY2p1c3pybGt3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAyNDM0NjEsImV4cCI6MjEwNTgxOTQ2MX0.r0r9FnSkiZf6wlutwuYe3k8lity_LvAuyN1Evbr5mDA';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
