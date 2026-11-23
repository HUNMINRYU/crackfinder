/** 원본 사진 위에 AI가 찾은 결함 박스와 이름을 겹쳐 그리는 컴포넌트입니다. */
import { useState } from 'react';
import { getDefectLabel } from '../utils/defectReview';

export type PhotoBox = { class_id: string; score: number; bbox?: [number, number, number, number] | null };

interface Props {
  src: string;
  alt: string;
  boxes: PhotoBox[];
}

export default function AnnotatedPhoto({ src, alt, boxes }: Props) {
  // 박스 좌표는 사진 기준 0~1 비율이라, 사진 비율을 알아낸 뒤에만 사진과 같은 크기의 틀 위에 그립니다.
  const [ratio, setRatio] = useState<number | null>(null);
  const drawable = boxes.filter((box): box is PhotoBox & { bbox: [number, number, number, number] } => Boolean(box.bbox));

  return (
    <div className="annotated-photo" style={ratio ? { ['--photo-ratio' as string]: String(ratio) } : undefined}>
      <img src={src} alt={alt} onLoad={(event) => setRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)} />
      {ratio !== null && drawable.map((box, index) => {
        const [x, y, w, h] = box.bbox;
        return (
          <div className="annotated-box" key={`${box.class_id}-${index}`} style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}>
            {/* 박스가 사진 위쪽 끝에 붙으면 이름표를 박스 안쪽으로 내려 잘리지 않게 합니다. */}
            <span className={y < 0.08 ? 'annotated-box-label inside' : 'annotated-box-label'}>{getDefectLabel(box.class_id)} {(box.score * 100).toFixed(0)}%</span>
          </div>
        );
      })}
    </div>
  );
}
