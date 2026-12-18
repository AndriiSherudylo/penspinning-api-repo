# ER-діаграма penspinning-api

```mermaid
erDiagram
    User {
        string UserID PK
        string Name
    }

    Trick {
        string TrickID PK
        string Name
        int StartSlot
        int EndSlot
    }

    Combo {
        string ComboID PK
        string Name
    }

    ComboTrick {
        string ComboTrickID PK
        string ComboID FK
        string TrickID FK
        int Position
    }

    UserTrick {
        string UserTrickID PK
        string UserID FK
        string TrickID FK
        string status
    }

    User ||--o{ UserTrick: ""
    Trick ||--o{ UserTrick: ""
    Combo ||--o{ ComboTrick: ""
    Trick ||--o{ ComboTrick: ""
```
