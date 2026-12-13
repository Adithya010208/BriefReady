export default {
  content: ['./index.html', './ui/**/*.{ts,tsx}'],
  corePlugins: { preflight: false },
  theme: { extend: {
    colors: Object.fromEntries(['bg','surface','surface-muted','border','text','text-muted','primary','primary-hover','primary-soft','highlight','confirmed','confirmed-bg','unclear','unclear-bg','missing','missing-bg','hypothetical','hypothetical-bg'].map(token => [token, 'var(--' + token + ')'])),
    fontFamily: {sans: ['IBM Plex Sans','sans-serif'], serif: ['Newsreader','serif'], mono: ['JetBrains Mono','monospace']},
    borderRadius: {control: '6px',panel: '8px'}
  }}
};
