// Local preview switch: true = zero-balance newcomer home; false = real account.
// HBuilderX Run uses development mode. Release builds always disable this preview.
export const PREVIEW_NEW_USER = false;
export function isNewUserPreview() {
  return process.env.NODE_ENV === 'development' && PREVIEW_NEW_USER;
}
