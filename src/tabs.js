// 탭 목록 — 새 탭(예: IB Table)은 여기에 한 줄 추가하고 pages/ 에 화면을 만든다.
import News from './pages/News.jsx';
import Work from './pages/Work.jsx';
import Issuance from './pages/Issuance.jsx';
import Direct from './pages/Direct.jsx';

export const TABS = [
  { key: 'news', name: 'News', desc: '미국·국내 증시, 전일 상한가·하한가, 주요 뉴스', Component: News },
  { key: 'work', name: '업무 현황', desc: 'RM별 딜 진행상황과 Drop 딜', Component: Work },
  { key: 'issuance', name: '발행 현황', desc: '신규발행 · 조기상환 예정 · 만기도래', Component: Issuance },
  { key: 'direct', name: '직접 투자', desc: '상장·비상장 메자닌, 신기술조합 보유 현황', Component: Direct },
];
