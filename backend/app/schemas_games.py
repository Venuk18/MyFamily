from typing import Literal

from pydantic import BaseModel, Field, model_validator

GameDifficulty = Literal["easy", "medium", "challenging"]
GameStatus = Literal["lobby", "active", "completed", "cancelled", "expired"]
RoundPhase = Literal["lobby", "question", "reveal", "completed", "cancelled", "expired"]
PlayerJoinStatus = Literal["pending", "joined", "declined"]
HostPersonality = Literal["energetic", "funny", "calm", "competitive", "mystery", "storytelling"]
ResponseType = Literal[
    "multiple_choice",
    "text_response",
    "voting",
    "prediction",
    "creative_response",
    "player_nomination",
    "secret_answer",
    "team_submission",
    "timed_response",
    "sequential_contribution",
    "role_selection",
    "guessing",
]


class GameGenerateRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    category: str = Field(default="social_bonding", min_length=2, max_length=60)
    difficulty: GameDifficulty = "easy"
    rounds: int = Field(default=5, ge=2, le=12)
    estimated_duration_minutes: int = Field(default=20, ge=5, le=120)
    participant_count: int | None = Field(default=None, ge=2, le=50)
    host_personality: HostPersonality = "energetic"
    topic_hint: str | None = Field(default=None, max_length=300)
    avoid_titles: list[str] = Field(default_factory=list, max_length=20)
    require_different_mechanic: bool = False


class GeneratedGameQuestion(BaseModel):
    round_number: int = Field(ge=1, le=20)
    round_title: str = Field(default="", max_length=140)
    instructions: str = Field(default="", max_length=300)
    prompt: str = Field(min_length=3, max_length=500)
    response_type: ResponseType = "multiple_choice"
    options: list[str] = Field(default_factory=list, max_length=6)
    correct_option_index: int | None = Field(default=0, ge=0, le=5)
    explanation: str = Field(default="", max_length=500)
    time_limit_seconds: int | None = Field(default=None, ge=10, le=600)
    hint: str | None = Field(default=None, max_length=240)
    points: int = Field(default=100, ge=10, le=1000)
    completion_criteria: str = Field(default="all_or_host", max_length=60)

    @model_validator(mode="after")
    def validate_round_options(self) -> "GeneratedGameQuestion":
        if self.response_type in ("multiple_choice", "guessing", "prediction") and len(self.options) < 2:
            raise ValueError(f"{self.response_type} rounds require at least 2 options.")
        if self.correct_option_index is not None and self.options:
            if self.correct_option_index >= len(self.options):
                raise ValueError("correct_option_index must be within options range.")
        return self


class GeneratedGamePreview(BaseModel):
    family_id: str
    family_name: str
    title: str
    description: str
    game_type: str = "custom_ai_game"
    category: str
    difficulty: GameDifficulty
    estimated_duration_minutes: int = 20
    min_participants: int = 2
    max_participants: int = 12
    participation_modes: list[str] = Field(default_factory=lambda: ["in_person", "remote", "hybrid"])
    objective: str = ""
    winning_conditions: str = "Highest score across all rounds wins."
    scoring_model: str = "points"
    materials: list[str] = Field(default_factory=list)
    host_personality: HostPersonality = "energetic"
    instructions: list[str] = Field(default_factory=list)
    rules: list[str] = Field(default_factory=list)
    total_rounds: int
    questions: list[GeneratedGameQuestion]
    model_used: str


class GameSessionCreateRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    title: str = Field(min_length=2, max_length=140)
    description: str = Field(default="", max_length=1000)
    game_type: str = Field(default="custom_ai_game", max_length=60)
    category: str = Field(default="social_bonding", max_length=60)
    difficulty: GameDifficulty = "easy"
    estimated_duration_minutes: int = Field(default=20, ge=5, le=180)
    max_participants: int = Field(default=12, ge=2, le=50)
    participation_modes: list[str] = Field(default_factory=lambda: ["in_person", "remote", "hybrid"])
    objective: str = Field(default="", max_length=400)
    winning_conditions: str = Field(default="", max_length=400)
    scoring_model: str = Field(default="points", max_length=60)
    materials: list[str] = Field(default_factory=list)
    host_personality: HostPersonality = "energetic"
    visibility: Literal["family", "invite_only"] = "family"
    instructions: list[str] = Field(default_factory=list)
    rules: list[str] = Field(default_factory=list)
    questions: list[GeneratedGameQuestion] = Field(min_length=1, max_length=20)
    invited_user_ids: list[str] = Field(default_factory=list)
    min_players: int = Field(default=2, ge=1, le=50)
    activity_id: str | None = Field(default=None, max_length=120)
    idempotency_key: str | None = Field(default=None, max_length=120)


class GameRespondRequest(BaseModel):
    action: Literal["join", "decline"]
    is_ready: bool = True


class GameReadyRequest(BaseModel):
    is_ready: bool


class GameWheelSpinRequest(BaseModel):
    question_id: str = Field(min_length=1, max_length=120)


class GameSubmitAnswerRequest(BaseModel):
    question_id: str = Field(min_length=1, max_length=120)
    selected_option_index: int | None = Field(default=None, ge=0, le=5)
    response_text: str | None = Field(default=None, max_length=1000)
    target_user_id: str | None = Field(default=None, max_length=120)

    @model_validator(mode="after")
    def validate_submission_content(self) -> "GameSubmitAnswerRequest":
        if (
            self.selected_option_index is None
            and (self.response_text is None or not self.response_text.strip())
            and not self.target_user_id
        ):
            raise ValueError("Provide an option index, text response, or target player.")
        return self


class GamePlayerResponse(BaseModel):
    user_id: str
    full_name: str
    avatar_url: str | None = None
    status: PlayerJoinStatus
    is_ready: bool = False
    joined_at: str | None = None


class GameQuestionPublicResponse(BaseModel):
    id: str
    round_number: int
    round_title: str = ""
    instructions: str = ""
    prompt: str
    response_type: ResponseType = "multiple_choice"
    options: list[str] = Field(default_factory=list)
    time_limit_seconds: int | None = None
    remaining_seconds: int | None = None
    hint: str | None = None
    points: int
    correct_option_index: int | None = None
    explanation: str | None = None


class GameAnswerRevealItem(BaseModel):
    user_id: str
    full_name: str
    selected_option_index: int | None = None
    response_text: str | None = None
    target_user_id: str | None = None
    target_user_name: str | None = None
    is_correct: bool
    points_awarded: int


class GameScoreResponse(BaseModel):
    user_id: str
    full_name: str
    score: int
    correct_count: int
    answered_count: int
    rank: int


class GameSessionSummaryResponse(BaseModel):
    id: str
    family_id: str
    title: str
    description: str
    game_type: str = "custom_ai_game"
    category: str
    difficulty: GameDifficulty
    estimated_duration_minutes: int = 20
    host_personality: HostPersonality = "energetic"
    total_rounds: int
    min_players: int
    max_participants: int = 12
    current_round: int
    round_phase: RoundPhase
    status: GameStatus
    session_code: str | None = None
    created_by: str
    created_at: str | None = None
    joined_count: int = 0
    player_count: int = 0
    my_status: PlayerJoinStatus | None = None


class GameSessionDetailResponse(BaseModel):
    id: str
    family_id: str
    family_name: str
    activity_id: str | None = None
    title: str
    description: str
    game_type: str
    category: str
    difficulty: GameDifficulty
    estimated_duration_minutes: int = 20
    min_players: int
    max_participants: int = 12
    participation_modes: list[str] = Field(default_factory=lambda: ["in_person", "remote", "hybrid"])
    objective: str = ""
    winning_conditions: str = ""
    scoring_model: str = "points"
    materials: list[str] = Field(default_factory=list)
    host_personality: HostPersonality = "energetic"
    visibility: str = "family"
    is_paused: bool = False
    session_code: str | None = None
    host_announcement: str = ""
    instructions: list[str] = Field(default_factory=list)
    rules: list[str] = Field(default_factory=list)
    total_rounds: int
    current_round: int
    round_phase: RoundPhase
    status: GameStatus
    created_by: str
    created_at: str | None = None
    players: list[GamePlayerResponse] = Field(default_factory=list)
    current_question: GameQuestionPublicResponse | None = None
    my_answer_option_index: int | None = None
    my_response_text: str | None = None
    my_target_user_id: str | None = None
    answered_user_ids: list[str] = Field(default_factory=list)
    round_answers: list[GameAnswerRevealItem] = Field(default_factory=list)
    leaderboard: list[GameScoreResponse] = Field(default_factory=list)
    winners: list[GameScoreResponse] = Field(default_factory=list)
    wheel_spin_index: int | None = Field(default=None, ge=0, le=5)
    wheel_spun_at: str | None = None
    reveal_started_at: str | None = None
