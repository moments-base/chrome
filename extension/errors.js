globalThis.CRM_ERRORS = Object.freeze({
  INVALID_TRACKING_ID: "추적 ID가 올바르지 않습니다.",
  INVALID_MAIL_CONTENT:
    "제목은 255자 이하이어야 합니다. 제목과 본문을 확인해 주세요.",
  PLAN_REQUIRED:
    "현재 플랜에서 사용할 수 없습니다. 서비스의 이용 플랜을 확인해 주세요.",
  UPDATE_FAILED:
    "제목·본문 저장에 실패했습니다. 같은 추적 ID로 저장을 다시 시도하세요.",
  ACCOUNT_CHANGED:
    "로그인 연결이 변경되어 저장을 중지했습니다. 다시 활성화해 주세요.",
  DRAFT_NOT_LINKED:
    "현재 로그인에서 만든 초안이 아닙니다. 연결 해제로 기존 이미지를 제거한 뒤 다시 활성화하세요.",
  COMPOSE_UNSUPPORTED:
    "이 작성창의 제목을 안전하게 찾지 못했습니다. 별도 작성창으로 열어 다시 시도하세요.",
  CONFIG_REQUIRED:
    "로그인 설정이 준비되지 않았습니다. 서비스 관리자에게 문의해 주세요.",
  LOGIN_REQUIRED: "확장 프로그램 팝업에서 서비스에 로그인해 주세요.",
  LOGIN_BUSY: "로그인 창에서 연결을 완료해 주세요.",
  LOGIN_CANCELLED:
    "로그인 창이 닫혔거나 연결에 실패했습니다. 다시 시도해 주세요.",
  INVALID_CALLBACK: "로그인 응답을 검증하지 못했습니다. 다시 로그인해 주세요.",
  AUTH_NOT_IMPLEMENTED:
    "서버의 확장 로그인 연결 API가 아직 준비되지 않았습니다.",
  INVALID_TOKEN: "서버가 유효한 서비스 Access JWT를 반환하지 않았습니다.",
  INVALID_PROFILE: "서비스 계정 응답 형식을 확인해 주세요.",
  FORBIDDEN:
    "서버가 요청을 거절했습니다. 계정 권한과 서버 인증 설정을 확인해 주세요.",
  TRACKING_NOT_IMPLEMENTED:
    "서버의 추적 이미지 생성 API가 아직 준비되지 않았습니다.",
  INVALID_IMAGE_URL: "서버의 추적 이미지 응답이 올바르지 않습니다.",
  NETWORK_ERROR:
    "서버에 연결하지 못했습니다. 주소·네트워크·호스트 권한을 확인해 주세요.",
  REQUEST_FAILED: "서버 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.",
  INVALID_MESSAGE: "허용되지 않은 확장 프로그램 요청입니다.",
  COMPOSE_CLOSED: "작성창이 닫혔습니다. 열린 작성창에서 다시 시도해 주세요.",
  INSERT_FAILED:
    "이미지를 삽입하지 못했습니다. 서식 있는 작성 모드인지 확인해 주세요.",
  EXTENSION_RELOADED:
    "확장 프로그램이 갱신되었습니다. Gmail을 새로고침해 주세요.",
});
