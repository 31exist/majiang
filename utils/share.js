// Fixed, user-approved calendar crop; never capture the sender's live account screen.
export function getShareAppMessage() {
  return {
    title: '输赢随手记，账目更清晰',
    path: '/pages/index/index',
    imageUrl: '/static/share/calendar-cover.png'
  };
}
