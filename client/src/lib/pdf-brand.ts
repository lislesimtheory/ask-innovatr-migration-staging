import { Font } from '@react-pdf/renderer';

export const BRAND = {
  violet:   '#3A2FBF',
  coral:    '#E8503A',
  cyan:     '#4EC9E8',
  amber:    '#F5C842',
  dark:     '#1E1B3A',
  cream:    '#FAF9F6',
  lightVio: '#EEF0FE',
  white:    '#FFFFFF',
  muted:    '#9CA3AF',
  bodyText: '#374151',
  border:   '#E5E7EB',
  n100:     '#F9F9F9',
  vioLight: '#C5C8F5',
};

Font.register({
  family: 'DM Serif Display',
  src: 'https://cdn.jsdelivr.net/npm/@fontsource/dm-serif-display/files/dm-serif-display-latin-400-normal.woff',
});

Font.register({
  family: 'DM Sans',
  fonts: [
    {
      src: 'https://cdn.jsdelivr.net/npm/@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff',
      fontWeight: 'normal',
    },
    {
      src: 'https://cdn.jsdelivr.net/npm/@fontsource/dm-sans/files/dm-sans-latin-700-normal.woff',
      fontWeight: 'bold',
    },
  ],
});

Font.registerHyphenationCallback(word => [word]);
