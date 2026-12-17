export function getCategoryBadgeStyle(categoryName = '', categoryId = '') {
  const key = `${categoryId} ${categoryName}`.toLowerCase();
  if (/cardio|shoulder|tricep/.test(key)) return 'bg-[#503744] border-[#67475a] text-[#f2c6d3]';
  if (/back|leg|core|bodyweight/.test(key)) return 'bg-[#3d384f] border-[#4f4869] text-[#d2c7f0]';
  return 'bg-[#47394f] border-[#59465f] text-[#e4c4ee]';
}
