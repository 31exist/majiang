// 胶囊左右对称留白，标题始终以整屏中心对齐。
export function calendarNavigationMetrics(info = {}, capsule = {}) {
  const width = Number(info.windowWidth) || 375;
  const status = Math.max(0, Number(info.statusBarHeight) || 0);
  const valid = capsule.width > 0 && capsule.height > 0 && capsule.left > width / 2 && capsule.top >= status;
  const top = valid ? capsule.top : status + 6;
  const height = valid ? capsule.height : 32;
  const inset = valid ? width - capsule.left + 8 : 104;
  return { top, height, totalHeight: top + height + 6, titleWidth: Math.max(0, width - 2 * inset) };
}
