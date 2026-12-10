/** 디자인 토큰 — 색·글꼴은 여기서만 바꾼다 */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F3F5F7', // 바탕
        ink: { DEFAULT: '#15202B', 2: '#4B5A67', 3: '#83919D' }, // 본문·보조·흐린 글자
        rule: { DEFAULT: '#DDE3E8', strong: '#BAC4CC' }, // 구분선
        harbor: { DEFAULT: '#0E5E6F', soft: '#E3EFF1', ink: '#0A4553' }, // 동작·선택(부산항 바다색)
        brand: '#D3122F', // 워드마크
        up: '#D1293D', // 상승(국내 관례: 빨강)
        down: '#1F5FBF', // 하락(파랑)
        caution: '#A86200',
      },
      fontFamily: {
        sans: ['Dotum', '돋움', 'DotumChe', '"Apple SD Gothic Neo"', '"Malgun Gothic"', 'sans-serif'], // 굵은 돋움체
      },
      fontSize: {
        meta: ['12px', '16px'],
        cell: ['13px', '18px'],
        body: ['14px', '21px'],
        h3: ['16px', '22px'],
        h2: ['20px', '26px'],
        fig: ['22px', '26px'],
        menu: ['26px', '30px'],
      },
      boxShadow: {
        float: '0 18px 48px -12px rgba(21,32,43,.28), 0 2px 6px rgba(21,32,43,.08)',
      },
    },
  },
  plugins: [],
};
