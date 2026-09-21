# 개발 진행 방식

## 도구
GitHub 코드·Issue·PR·Projects, 기존 팀 채팅방, 허가된 대용량 공유 저장소만 우선 사용합니다. Jira·Slack·Notion 추가 도입은 필수가 아닙니다.

## 현황판
[실제 보드](https://github.com/users/HUNMINRYU/projects/1)는 Todo → In Progress → Review → Done입니다. 막힘은 Blocked 상태와 원인으로 기록합니다. 새 저장소 이슈는 자동으로 보드에 추가됩니다.

## main 보호
가능하면 PR 필수, 리뷰 1명, CI의 Backend tests·Web build 통과, force push·삭제 금지를 적용합니다. GitHub 요금제/비공개 저장소 기능 제한 시 유료 변경이나 공개 전환을 임의로 하지 않고 수동 PR 규칙으로 운영합니다. 실제 강제 여부는 GitHub 설정에서 확인해야 합니다.

## 첫 통합 기준
모델·로봇 완성을 기다리지 않습니다. mock edge → API 저장 → 웹 조회 → 판정 수정이 먼저 연결돼야 합니다. 이후 각 모듈을 실제 구현으로 교체합니다.

## 커밋 예시
feat(api): add inspection events
fix(edge): preserve capture timestamp
docs(team): record camera decision
test(api): reject invalid score

## 작업 보드 예시

![담당별 첫 이슈 5개가 연결된 비공개 작업 보드](images/project-board.png)
