CREATE TABLE learning_exam (
 family_id TEXT NOT NULL,
 child_user_id TEXT NOT NULL,
 best_score INTEGER NOT NULL CHECK(best_score BETWEEN 0 AND 100),
 task_id TEXT UNIQUE,
 PRIMARY KEY(family_id,child_user_id),
 FOREIGN KEY(family_id,child_user_id) REFERENCES child_accounts(family_id,child_user_id) ON DELETE CASCADE,
 FOREIGN KEY(family_id,child_user_id,task_id) REFERENCES tasks(family_id,child_user_id,id)
) STRICT;
