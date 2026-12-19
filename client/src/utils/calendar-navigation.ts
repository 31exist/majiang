interface WindowInfo { windowWidth?: number; statusBarHeight?: number }
interface Capsule { width: number; height: number; top: number; left: number }

// 胶囊左右对称留白。坐标暂不可用时预留胶囊位置。
export function calendarNavigationMetrics(info: WindowInfo = {}, capsule?: Capsule) {
  const width = Number(info.windowWidth) || 375;
  const status = Math.max(0, Number(info.statusBarHeight) || 0);
  const valid = capsule && capsule.width > 0 && capsule.height > 0 && capsule.left > width / 2
    && capsule.left + capsule.width <= width && capsule.top >= status ? capsule : null;
  const top = valid ? valid.top : status + 6;
  const height = valid ? valid.height : 32;
  const inset = valid ? width - valid.left + 8 : 104;
  const titleWidth = Math.max(0, width - 2 * inset);
  // 2026年12月最多占 5.6 个全角字符。多月标题保持同一字号。
  return { top, height, totalHeight: top + height + 6, titleWidth, titleSize: Math.min(22, titleWidth / 5.6) };
}
