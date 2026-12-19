import { calendarNavigationMetrics } from '../../../utils/calendar-navigation';

function readMetrics() {
  let info, capsule;
  try { info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync(); } catch {}
  try { capsule = wx.getMenuButtonBoundingClientRect(); } catch {}
  return calendarNavigationMetrics(info, capsule);
}

Component({
  options: { virtualHost: true },
  properties: {
    title: { type: String, value: '' },
    showBack: { type: Boolean, value: false },
  },
  data: { metrics: readMetrics() },
  lifetimes: { attached() { this.updateLayout(); } },
  pageLifetimes: {
    show() { this.updateLayout(); },
    resize() { this.updateLayout(); },
  },
  methods: {
    updateLayout() {
      const metrics = readMetrics();
      const previous = this.data.metrics;
      if (metrics.top !== previous.top || metrics.height !== previous.height || metrics.titleWidth !== previous.titleWidth) {
        this.setData({ metrics });
      }
    },
    goBack() { this.triggerEvent('back'); },
  },
});
