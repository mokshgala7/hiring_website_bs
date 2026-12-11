import re
from typing import Literal
from pydantic import BaseModel, Field, model_validator, ConfigDict


class Model(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class Settings(Model):
    mcq_minutes: int = Field(35, ge=1, le=240)
    written_minutes: int = Field(20, ge=1, le=240)
    transition_minutes: int = Field(3, ge=1, le=60)
    question_count: int = Field(10, ge=1, le=200)
    marks: int = Field(10, ge=1, le=100)
    threshold: float = Field(75, ge=0, le=100)
    expiry_days: int = Field(7, ge=1, le=180)
    sound_threshold: float = Field(0.12, gt=0, le=1)
    sound_duration_ms: int = Field(700, ge=100, le=10000)
    sound_cooldown_ms: int = Field(5000, ge=1000, le=60000)


class Question(Model):
    kind: Literal["mcq", "written"]
    title: str = Field(min_length=1, max_length=200)
    prompt: str = Field(min_length=1, max_length=8000)
    options: dict[str, str] = {}
    correct: str = ""
    guidance: str = Field(min_length=1, max_length=8000)

    @model_validator(mode="after")
    def valid_options(self):
        if self.kind == "mcq" and (
            not 2 <= len(self.options) <= 12
            or self.correct not in self.options
            or not all(
                k and v.strip() and len(v) <= 2000 for k, v in self.options.items()
            )
        ):
            raise ValueError("Each MCQ needs options and a matching correct ID")
        return self


class Version(Model):
    assessment: str | None = None
    title: str = Field(min_length=1, max_length=160)
    config: Settings
    questions: list[Question] = Field(min_length=2, max_length=300)

    @model_validator(mode="after")
    def usable_bank(self):
        if sum(
            q.kind == "mcq" for q in self.questions
        ) < self.config.question_count or not any(
            q.kind == "written" for q in self.questions
        ):
            raise ValueError(
                "Include enough MCQs for the configured count and at least one written question"
            )
        return self


class Profile(Model):
    mobile: str = Field(pattern=r"^\+?[0-9 ()-]{7,19}$")
    college: str = Field(min_length=2, max_length=200)
    degree: str = Field(min_length=1, max_length=120)
    specialisation: str = Field(min_length=1, max_length=120)
    year: int = Field(ge=1950, le=2100)
    city: str = Field(min_length=1, max_length=120)

    @model_validator(mode="after")
    def valid_mobile(self):
        if not 7 <= len(re.sub(r"\D", "", self.mobile)) <= 15:
            raise ValueError("Enter a mobile number with 7 to 15 digits")
        return self


class Start(Model):
    token: str = Field(min_length=32, max_length=128)
    profile: Profile
    acknowledged: Literal[True]
    camera: Literal[True]
    microphone: Literal[True]


class Save(Model):
    stage: Literal["mcq", "written"]
    qid: str
    value: str = Field(max_length=20000)
    marked: bool = False
    eliminated: list[str] = Field(default_factory=list, max_length=12)
    revision: int = Field(ge=0)
