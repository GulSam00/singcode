/**
 * 비율을 넓이로 옮기는 트리맵 배치(squarified, Bruls·Huizing·van Wijk 2000).
 *
 * 왜 squarified인가: 가장 단순한 배치(한 방향으로 차례로 자르기)는 넓이는 맞아도 칸이 국수처럼
 * 길쭉해진다. 칸마다 사진을 까는 화면이라 칸이 정사각형에 가까울수록 얼굴이 덜 잘린다.
 * 이 알고리즘은 줄을 하나씩 쌓으면서 "이 칸을 지금 줄에 넣으면 가장 길쭉한 칸이 더 나빠지는가"만
 * 보고 줄을 끊는다. 칸 수가 4개 남짓이라 계산 비용은 무시해도 된다.
 *
 * 결과는 0~1 비율 좌표다. 컨테이너 크기를 몰라도 되고, CSS %로 바로 쓸 수 있다.
 * 단, 비율 좌표에서 "정사각형에 가깝다"를 판단하려면 컨테이너의 가로:세로 비가 필요하다.
 */

export interface TreemapInput<T> {
  value: number;
  data: T;
}

export interface TreemapRect<T> {
  /** 0~1, 컨테이너 너비 대비 */
  x: number;
  y: number;
  width: number;
  height: number;
  data: T;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 줄(row)에 담긴 넓이들을 한 변 길이 side에 깔았을 때 가장 길쭉한 칸의 가로세로비 */
function worstRatio(areas: number[], side: number): number {
  const sum = areas.reduce((acc, area) => acc + area, 0);
  const max = Math.max(...areas);
  const min = Math.min(...areas);
  const sideSq = side * side;
  const sumSq = sum * sum;
  return Math.max((sideSq * max) / sumSq, sumSq / (sideSq * min));
}

/**
 * values를 넓이 비율 그대로 나눠 배치한다. 값이 0 이하인 항목은 그리지 않는다.
 * 주어진 순서대로 배치한다 — 원 논문은 큰 값부터 넣으라고 하지만, 화면에서는 "그 외"처럼
 * 값과 상관없이 맨 끝에 와야 하는 칸이 있어 정렬은 호출부가 정한다(큰 값부터면 가장 고르게 나온다).
 * @param aspect 컨테이너의 가로 / 세로. 비율 좌표를 실제 모양으로 펴서 계산하기 위해 쓴다.
 */
export function squarify<T>(items: TreemapInput<T>[], aspect: number): TreemapRect<T>[] {
  const positive = items.filter(item => item.value > 0);
  const total = positive.reduce((acc, item) => acc + item.value, 0);
  if (positive.length === 0 || total <= 0 || aspect <= 0) return [];

  // 가로 aspect, 세로 1인 상자에서 계산하고 마지막에 x만 aspect로 나눠 0~1로 되돌린다.
  const scale = aspect / total;
  const queue = positive.map(item => ({ area: item.value * scale, data: item.data }));

  const rects: TreemapRect<T>[] = [];
  let box: Box = { x: 0, y: 0, width: aspect, height: 1 };
  let row: typeof queue = [];

  const layoutRow = () => {
    const rowArea = row.reduce((acc, cell) => acc + cell.area, 0);
    const isWide = box.width >= box.height;

    if (isWide) {
      // 상자가 가로로 넓으면 왼쪽에 세로 기둥 하나를 세우고 그 안을 위에서 아래로 자른다.
      const columnWidth = rowArea / box.height;
      let cursorY = box.y;
      for (const cell of row) {
        const cellHeight = cell.area / columnWidth;
        rects.push({
          x: box.x,
          y: cursorY,
          width: columnWidth,
          height: cellHeight,
          data: cell.data,
        });
        cursorY += cellHeight;
      }
      box = { ...box, x: box.x + columnWidth, width: box.width - columnWidth };
    } else {
      const rowHeight = rowArea / box.width;
      let cursorX = box.x;
      for (const cell of row) {
        const cellWidth = cell.area / rowHeight;
        rects.push({ x: cursorX, y: box.y, width: cellWidth, height: rowHeight, data: cell.data });
        cursorX += cellWidth;
      }
      box = { ...box, y: box.y + rowHeight, height: box.height - rowHeight };
    }
    row = [];
  };

  for (const cell of queue) {
    const side = Math.min(box.width, box.height);
    const currentAreas = row.map(item => item.area);
    if (
      row.length === 0 ||
      worstRatio([...currentAreas, cell.area], side) <= worstRatio(currentAreas, side)
    ) {
      row.push(cell);
    } else {
      layoutRow();
      row.push(cell);
    }
  }
  if (row.length > 0) layoutRow();

  // 부동소수 누적 오차로 마지막 칸이 1을 살짝 넘거나 모자라는 것을 잘라 낸다.
  return rects.map(rect => ({
    ...rect,
    x: rect.x / aspect,
    width: Math.min(rect.width / aspect, 1 - rect.x / aspect),
    y: rect.y,
    height: Math.min(rect.height, 1 - rect.y),
  }));
}

/**
 * 아주 작은 몫이 읽을 수 없는 실선이 되지 않도록 바닥을 깐다.
 * 바닥을 올린 만큼 큰 몫들에서 비율대로 덜어 내 합은 그대로 둔다.
 * 이 보정이 걸린 화면에서는 넓이가 비율과 정확히 같지 않으므로, 숫자(%)는 원래 값으로 따로 적는다.
 */
export function withMinimumShare<T>(items: TreemapInput<T>[], minShare: number): TreemapInput<T>[] {
  const total = items.reduce((acc, item) => acc + Math.max(item.value, 0), 0);
  if (total <= 0) return items;

  const floor = total * minShare;
  const small = items.filter(item => item.value > 0 && item.value < floor);
  if (small.length === 0) return items;

  const lifted = small.reduce((acc, item) => acc + (floor - item.value), 0);
  const largeTotal = items
    .filter(item => item.value >= floor)
    .reduce((acc, item) => acc + item.value, 0);
  // 모든 칸이 바닥 아래인 경우(항목이 너무 많을 때)는 보정하지 않는다.
  if (largeTotal <= lifted) return items;

  return items.map(item => {
    if (item.value <= 0) return item;
    if (item.value < floor) return { ...item, value: floor };
    return { ...item, value: item.value - (lifted * item.value) / largeTotal };
  });
}
