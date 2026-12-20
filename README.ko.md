<div align="center">

<img src="resources/logo.svg" width="96" alt="">

# JustChat

언어가 다른 친구와 바로 이야기하는 음성 채팅.<br>
각자 자기 언어로 말하고, 상대의 말은 내 언어로, 상대 본인과 비슷한 목소리로 들립니다.

[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md) · **한국어**

**[브라우저에서 바로 쓰기](https://justchat.party)** · **[Windows용 다운로드](https://justchat.party/download/)**

가입도 설치도 필요 없습니다. 초대 링크를 열고 '참가'를 누르면 바로 대화에 들어갑니다.

</div>

![네 사람의 통화](docs/images/call.webp)

Windows와 브라우저에서 쓰는 음성 및 텍스트 채팅입니다. 음성 인식, 번역, 음성 합성은 참가자의 컴퓨터에서 처리합니다. 회원 가입은 없습니다. Windows 버전은 저희 서버 없이 동작하고, 브라우저 버전 [justchat.party](https://justchat.party)는 페이지를 불러오고 연결을 돕는 데 그 서버를 씁니다.

그룹에 텍스트 채널과 언제든 드나들 수 있는 음성 채널을 만들 수 있습니다. 창이나 화면을 소리와 함께 공유할 수 있고, 여러 명이 동시에 공유할 수 있습니다.

지원 언어: 중국어, 영어, 일본어, 한국어, 독일어, 프랑스어, 스페인어, 이탈리아어, 포르투갈어, 러시아어, 인도네시아어, 태국어, 베트남어, 네덜란드어, 튀르키예어, 힌디어, 말레이어. 실험적: 아랍어, 폴란드어, 스웨덴어, 광둥어

## 설치

1. [justchat.party/download](https://justchat.party/download/)에서 `JustChat-Setup-x.y.z.exe`를 내려받아 실행합니다. 코드 서명이 없으므로 Windows 확인 화면에서 '추가 정보 › 실행'을 선택하세요.
2. 이름과 듣고 싶은 언어를 정하고 모델을 다운로드합니다.
3. 친구 코드를 보내거나 방을 만들어 초대 링크를 공유합니다.

| | 전체 | 자막만 |
|---|---|---|
| 그래픽 카드 | 메모리 8 GB(4–6 GB에서는 작은 인식 모델 사용) | 필요 없음 |
| 또는 프로세서 | 빠른 6코어 이상 | 4코어 |
| 메모리 | 12 GB | 8 GB |
| 다운로드 | 4.3 GB | 3.0 GB |

64비트 Windows 10 또는 11이 필요합니다. 인도네시아어, 태국어, 베트남어 등 두 번째 음성 모델이 말하는 언어로 들으려면 추가 음성 팩(3 GB)과 8 GB 그래픽 카드가 필요합니다.

## 알아 두실 점

- 번역은 틀릴 수 있습니다. 원문은 항상 표시됩니다.
- 참가자끼리 직접 연결되므로 서로의 IP 주소가 보입니다. TURN 서버를 설정하면 숨길 수 있습니다.
- 녹음, 채팅, 키는 내 컴퓨터에 저장됩니다. 목소리 특징은 허용한 경우에만 통화 상대에게 전달됩니다.
- justchat.party를 쓰는 프로그램은 사용 현황 집계(통화 길이, 인원과 언어, 잘 안 된 점)를 보냅니다. 이름, 대화 내용, 상대는 보내지 않습니다. 설정에서 '공개 서버 사용'을 끄면 아무것도 보내지 않습니다.
- 로그인 링크(30분 동안 유효)로 계정, 친구, 그룹을 웹, 데스크톱 앱, 다른 컴퓨터로 옮길 수 있습니다.
- 컴퓨터를 바꿀 때는 계정, 친구, 채팅을 암호화된 그림(신원 카드)으로 저장해 네트워크 없이 새 컴퓨터에서 복원할 수도 있습니다.
- 서로 다른 네트워크 사이의 통화는 아직 충분히 검증하지 못했습니다. 문제는 [Issues](https://github.com/Hankawa/JustTalk/issues)에 알려 주세요.

개발에 관해서는 [CONTRIBUTING](CONTRIBUTING.md)(영어)을 참고하세요. 라이선스: [Apache License 2.0](LICENSE)(© 2026 Hankawa), [타사 구성 요소](THIRD-PARTY-NOTICES.md)

## 공개 범위

JustChat은 말이 통하지 않는 사람들도 자연스럽게 대화할 수 있도록 만들었습니다. 다른 사람들이 이를 바탕으로 더 나은 것을 만든다면 기쁘겠습니다.

- **앱, 웹 버전, 프로토콜, 서버**는 Apache License 2.0 오픈 소스입니다. 내 목소리가 어떻게 처리되는지 확인하고, 직접 빌드하고, 서버를 운영하고, 나만의 버전을 만들 수 있습니다.
- **연구**: JustChat의 실제 동작을 측정한 자료는 [docs/research](docs/research)에 있습니다(주로 중국어). 직접 학습한 모델이나 번역 평가 방법 같은 연구는 하나씩 공개 여부와 시기, 형태(코드, 논문, 보고서, 모델 파일)를 정하고 그때마다 조건을 밝힙니다.
- **대화는 공개되지 않습니다.** 문제 신고를 위한 보관이나 연구·학습 이용을 허용해도 공개까지 허용한 것은 아닙니다.
- **'JustChat'이라는 이름**은 라이선스에 포함되지 않습니다: [TRADEMARKS](TRADEMARKS.md)(영어). 인용: [CITATION.cff](CITATION.cff)

## 후원

JustChat은 무료 오픈 소스입니다. 친구와 이야기하는 데 도움이 되었다면 개발을 후원해 주세요.

[![Support JustChat on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/hankawa)

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=Hankawa/JustTalk&type=Date)](https://www.star-history.com/#Hankawa/JustTalk&Date)
