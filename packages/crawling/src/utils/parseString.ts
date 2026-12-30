export const parseText = (text: string) => {
  return text
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[※★☆○●◎◇◆□■△▲▽▼→←↑↓↔]/g, '')
    .trim();
};
