/** 한글 리포트를 캔버스에 그린 뒤 외부 라이브러리 없이 PDF 파일로 내려받습니다. */
import type { Inspection } from '../mockData';
import type { DetectionEvent } from '../components/DetectionLogPanel';
import { getReviewStatus, getVisibleDefects } from './defectReview';

const PAGE_WIDTH = 1240;
const PAGE_HEIGHT = 1754;

export async function exportInspectionPdf(inspection: Inspection, events: DetectionEvent[]) {
  await document.fonts.ready;
  const pages: HTMLCanvasElement[] = [];
  let canvas: HTMLCanvasElement;
  let context!: CanvasRenderingContext2D;
  let y = 0;
  const text = (value: string, x: number, top: number, size = 22, color = '#191f28', bold = false) => {
    context.font = `${bold ? 700 : 400} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    context.fillStyle = color; context.fillText(value, x, top);
  };
  const newPage = () => {
    canvas = document.createElement('canvas'); canvas.width = PAGE_WIDTH; canvas.height = PAGE_HEIGHT;
    const nextContext = canvas.getContext('2d');
    if (!nextContext) throw new Error('PDF 이미지 생성에 실패했습니다.');
    context = nextContext; context.fillStyle = '#ffffff'; context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    text('CrackFinder.', 72, 88, 34, '#191f28', true);
    text('관로 검사 리포트 · 목업 데이터', 72, 128, 20, '#59636e');
    pages.push(canvas); y = 196;
  };
  // 긴 검사명과 작업자 메모도 페이지 폭을 넘지 않도록 실제 글자 폭을 기준으로 줄바꿈합니다.
  const lines = (value: string, width: number, size = 22) => {
    context.font = `400 ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    const output: string[] = [];
    for (const paragraph of value.split('\n')) {
      let line = '';
      for (const character of paragraph) {
        if (line && context.measureText(line + character).width > width) { output.push(line); line = ''; }
        line += character;
      }
      output.push(line);
    }
    return output;
  };
  const paragraph = (value: string, size = 22, color = '#191f28', bold = false) => {
    for (const line of lines(value, PAGE_WIDTH - 144, size)) {
      if (y > PAGE_HEIGHT - 110) newPage();
      text(line, 72, y, size, color, bold); y += size * 1.5;
    }
  };
  newPage();
  paragraph(inspection.name, 32, '#191f28', true); y += 20;
  const status = { scheduled: '예정', in_progress: '진행 중', complete: '완료' }[inspection.inspection_status];
  for (const line of [
    `위치  ${inspection.location}`, `검사일  ${inspection.date}`, `검사 상태  ${status} · 검사 유형  ${inspection.inspection_type}`,
    `검사 구간  ${inspection.start_position_m.toFixed(1)} ~ ${inspection.end_position_m.toFixed(1)} m`,
    `담당자  ${inspection.assignee || '미입력'} · 로봇 ID  ${inspection.robot_id}`, `관 직경  ${inspection.diameter_mm} mm · 관 재질  ${inspection.material}`,
  ]) paragraph(line);
  const length = inspection.end_position_m - inspection.start_position_m;
  // 화면과 같은 오탐 제외 기준으로 집계하되 아래 기록에는 오탐 이력도 남깁니다.
  const defectCount = getVisibleDefects(events).length;
  y += 22; paragraph(`총 결함 수  ${defectCount}건 · 결함 밀도  ${length > 0 ? (defectCount / length).toFixed(2) : '0.00'}개/m`, 24, '#191f28', true);
  paragraph(`전체 검토 기록 ${events.length}건 · 오탐 ${events.length - defectCount}건 (결함 수에서 제외)`, 20, '#59636e');
  if (inspection.memo) { y += 12; paragraph(`검사 메모  ${inspection.memo}`, 20, '#59636e'); }
  y += 32; paragraph('결함 상세', 26, '#191f28', true); y += 10;
  if (!events.length) paragraph('발견된 결함 없음', 22, '#59636e');
  for (const event of [...events].sort((a, b) => (b.detections[0]?.score ?? 0) - (a.detections[0]?.score ?? 0))) {
    if (y > PAGE_HEIGHT - 320) newPage();
    const detection = event.detections[0]; const score = detection?.score ?? 0;
    const severity = score >= .8 ? '높음' : score >= .5 ? '보통' : '낮음';
    const name = (detection?.class_id ?? '알 수 없음').replace(/\s*\([^)]*\)/g, '').replace('Crack', '균열').replace('Leakage', '누수').replace('Surface Damage', '표면 손상');
    context.strokeStyle = '#e5e8eb'; context.beginPath(); context.moveTo(72, y - 12); context.lineTo(PAGE_WIDTH - 72, y - 12); context.stroke(); y += 20;
    paragraph(`${name} · 심각도 ${severity}`, 24, '#191f28', true);
    paragraph(`위치 ${event.observed_position_m?.toFixed(2) ?? '알 수 없음'} m · ${event.clock}시 방향`, 21);
    paragraph(`AI 신뢰도 ${(score * 100).toFixed(0)}%`, 21);
    paragraph(`검토 상태  ${getReviewStatus(event)}`, 21, '#59636e');
    paragraph(`작업자 메모  ${event.review.note || '없음'}`, 21, '#59636e'); y += 28;
  }
  // 브라우저 기본 한글 글꼴로 만든 이미지 페이지를 PDF에 넣어 별도 폰트 다운로드를 피합니다.
  const images: Uint8Array[] = [];
  for (let index = 0; index < pages.length; index++) {
    context = pages[index].getContext('2d')!;
    text(`${index + 1} / ${pages.length}`, PAGE_WIDTH - 142, PAGE_HEIGHT - 56, 18, '#59636e');
    const blob = await new Promise<Blob>((resolve, reject) => pages[index].toBlob((value) => value ? resolve(value) : reject(new Error('PDF 페이지 변환에 실패했습니다.')), 'image/jpeg', .94));
    images.push(new Uint8Array(await blob.arrayBuffer()));
  }
  const pdf = createImagePdf(images);
  const url = URL.createObjectURL(pdf);
  const link = document.createElement('a'); link.href = url;
  link.download = `${inspection.name.replace(/[\\/:*?"<>|]/g, '_')}_검사리포트.pdf`;
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function createImagePdf(images: Uint8Array[]): Blob {
  // PDF 객체와 바이트 위치를 함께 기록해 여러 페이지에서도 올바른 참조 테이블을 만듭니다.
  const encoder = new TextEncoder(); const parts: Uint8Array[] = []; const offsets = [0]; let length = 0;
  const append = (value: string | Uint8Array) => { const bytes = typeof value === 'string' ? encoder.encode(value) : value; parts.push(bytes); length += bytes.length; };
  const object = (id: number, body: string) => { offsets[id] = length; append(`${id} 0 obj\n${body}\nendobj\n`); };
  append('%PDF-1.4\n'); object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, index) => `${3 + index * 3} 0 R`).join(' ')}] >>`);
  images.forEach((bytes, index) => {
    const page = 3 + index * 3; const image = page + 1; const content = page + 2;
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Report ${image} 0 R >> >> /Contents ${content} 0 R >>`);
    offsets[image] = length;
    append(`${image} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${PAGE_WIDTH} /Height ${PAGE_HEIGHT} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
    append(bytes); append('\nendstream\nendobj\n');
    const command = 'q\n595.28 0 0 841.89 0 0 cm\n/Report Do\nQ\n';
    object(content, `<< /Length ${encoder.encode(command).length} >>\nstream\n${command}endstream`);
  });
  const start = length; const count = 3 + images.length * 3;
  append(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) append(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  append(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
