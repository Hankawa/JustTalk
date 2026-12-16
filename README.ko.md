<div align="center">

<img src="resources/logo.svg" width="96" alt="">

# JustTalk

언어가 다른 친구와 바로 이야기하는 음성 채팅.<br>
각자 자기 언어로 말하고, 상대의 말은 내 언어로, 상대 본인과 비슷한 목소리로 들립니다.

[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md) · **한국어**

</div>

![네 사람의 통화](docs/images/call.webp)

Windows용 음성 및 텍스트 채팅입니다. 음성 인식, 번역, 음성 합성은 참가자의 컴퓨터에서 처리합니다. JustTalk 서버도 회원 가입도 없습니다.

지원 언어: 중국어, 영어, 일본어, 한국어, 독일어, 프랑스어, 스페인어, 이탈리아어, 포르투갈어, 러시아어, 인도네시아어, 태국어, 베트남어

## 설치

1. [Releases](https://github.com/Hankawa/JustTalk/releases)에서 `JustTalk-Setup-x.y.z.exe`를 내려받아 실행합니다. 코드 서명이 없으므로 Windows 확인 화면에서 '추가 정보 › 실행'을 선택하세요.
2. 이름과 듣고 싶은 언어를 정하고 모델을 다운로드합니다.
3. 친구 코드를 보내거나 방을 만들어 초대 링크를 공유합니다.

| | 전체 | 자막만 |
|---|---|---|
| 그래픽 카드 | 메모리 8 GB(4–6 GB에서는 작은 인식 모델 사용) | 필요 없음 |
| 또는 프로세서 | 빠른 6코어 이상 | 4코어 |
| 메모리 | 12 GB | 8 GB |
| 다운로드 | 4.3 GB | 3.0 GB |

64비트 Windows 10 또는 11이 필요합니다. 인도네시아어, 태국어, 베트남어 음성으로 들으려면 추가 음성 팩(3 GB)과 8 GB 그래픽 카드가 필요합니다.

## 알아 두실 점

- 번역은 틀릴 수 있습니다. 원문은 항상 표시됩니다.
- 참가자끼리 직접 연결되므로 서로의 IP 주소가 보입니다. TURN 서버를 설정하면 숨길 수 있습니다.
- 녹음, 채팅, 키는 내 컴퓨터에 저장됩니다. 목소리 특징은 허용한 경우에만 통화 상대에게 전달됩니다.
- 서로 다른 네트워크 사이의 통화는 아직 충분히 검증하지 못했습니다. 문제는 [Issues](https://github.com/Hankawa/JustTalk/issues)에 알려 주세요.

개발에 관해서는 [CONTRIBUTING](CONTRIBUTING.md)(영어)을 참고하세요. 라이선스: [MIT](LICENSE), [타사 구성 요소](THIRD-PARTY-NOTICES.md)
