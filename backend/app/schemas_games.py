from typing import Literal

from pydantic import BaseModel, Field, model_validator

GameDifficulty = Literal["easy", "medium", "challenging"]
GameStatus = Literal["lobby", "active", "completed", "cancelled"]
RoundPhase = Literal["lobby", "question", "reveal", "completed", "cancelled"]
PlayerJoinStatus = Literal["pending", "joined", "declined"]


class GameGenerateRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    category: str = Field(default="bonding_game", min_length=2, max_length=60)
    difficulty: GameDifficulty = "easy"
    rounds: int = Field(default=5, ge=2, le=10)
    topic_hint: str | None = Field(default=None, max_length=240)


class GeneratedGameQuestion(BaseModel):
    round_number: int = Field(ge=1, le=20)
    prompt: str = Field(min_length=3, max_length=400)
    options: list[str] = Field(min_length=2, max_length=4)
    correct_option_index: int = Field(ge=0, le=3)
    explanation: str = Field(default="", max_length=400)
    points: int = Field(default=100, ge=10, le=1000)

    @model_validator(mode="after")
    def validate_correct_index(self) -> "GeneratedGameQuestion":
        if self.correct_option_index >= len(self.options):
            raise ValueError("correct_option_index must be within options range.")
        return self


class GeneratedGamePreview(BaseModel):
    family_id: str
    family_name: str
    title: str
    description: str
    game_type: str = "who_knows_best"
    category: str
    difficulty: GameDifficulty
    instructions: list[str] = Field(default_factory=list)
    rules: list[str] = Field(default_factory=list)
    total_rounds: int
    questions: list[GeneratedGameQuestion]
    model_used: str


class GameSessionCreateRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    title: str = Field(min_length=2, max_length=140)
    description: str = Field(default="", max_length=1000)
    category: str = Field(default="bonding_game", max_length=60)
    difficulty: GameDifficulty = "easy"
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


class GameSubmitAnswerRequest(BaseModel):
    question_id: str = Field(min_length=1, max_length=120)
    selected_option_index: int = Field(ge=0, le=3)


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
    prompt: str
    options: list[str]
    points: int
    # Populated ONLY when round_phase is 'reveal' or 'completed'
    correct_option_index: int | None = None
    explanation: str | None = None


class GameAnswerRevealItem(BaseModel):
    user_id: str
    full_name: str
    selected_option_index: int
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
    category: str
    difficulty: GameDifficulty
    total_rounds: int
    min_players: int
    current_round: int
    round_phase: RoundPhase
    status: GameStatus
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
    instructions: list[str] = Field(default_factory=list)
    rules: list[str] = Field(default_factory=list)
    total_rounds: int
    min_players: int
    current_round: int
    round_phase: RoundPhase
    status: GameStatus
    created_by: str
    created_at: str | None = None
    players: list[GamePlayerResponse] = Field(default_factory=list)
    current_question: GameQuestionPublicResponse | None = None
    my_answer_option_index: int | None = None
    answered_user_ids: list[str] = Field(default_factory=list)
    round_answers: list[GameAnswerRevealItem] = Field(default_factory=list)
    leaderboard: list[GameScoreResponse] = Field(default_factory=list)
    winners: list[GameScoreResponse] = Field(default_factory=list)
