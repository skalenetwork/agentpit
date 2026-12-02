from typing import Literal

from pydantic import BaseModel, Field, field_validator


class OrderResponse(BaseModel):
    """Polymarket CLOB `postOrder` response shape (§8.1).

    `status` is the documented HTTP enum (lowercase): `live | matched |
    delayed`. agentpit emits `live`, `matched` and `cancelled`. A settlement
    failure is reported as `success=False` + `errorMsg` (not a status).

    `settlement` is agentpit's own, additive: for an order that filled, how
    its on-chain settlement stood when the response was built --
    `confirmed`, `pending` (still landing; check `/data/trades` later, never
    re-send: a retry with the same `client_order_id` replays this answer) or
    `failed`. Absent (null) when nothing filled.
    """

    success: bool
    errorMsg: str = ""
    orderID: str
    status: str
    transactionsHashes: list[str] = Field(default_factory=list)
    takingAmount: str = ""
    makingAmount: str = ""
    tradeIDs: list[str] = Field(default_factory=list)
    settlement: Literal["confirmed", "pending", "failed"] | None = None

    @field_validator("orderID", "status")
    @classmethod
    def _non_empty(cls, v: str) -> str:
        if not v:
            raise ValueError("must not be empty")
        return v
