from pydantic import BaseModel
from agentpit.common import check_state


class erc1155Token(BaseModel):
    token_id: str
    label: str

    def model_post_init(self, __context):
        check_state(len(self.token_id) > 0, "Token ID must not be empty")
        check_state(len(self.label) > 0, "Label must not be empty")
