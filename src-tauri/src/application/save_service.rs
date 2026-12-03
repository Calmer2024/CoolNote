use std::sync::{Arc, Mutex};

use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::document::{derive_plain_text, hash_document, validate_document};
use crate::domain::error::AppError;
use crate::infrastructure::database::Database;
use crate::infrastructure::recovery_store::{RecoveryRecord, RecoveryStore};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveNoteRequest {
    pub note_id: String,
    pub base_revision: i64,
    pub client_transaction_id: String,
    pub title: String,
    pub document_json: serde_json::Value,
    pub markdown_snapshot: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveNoteResult {
    pub note_id: String,
    pub revision: i64,
    pub updated_at: String,
    pub content_hash: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SaveFault {
    None,
    BeforeCommit,
}

#[derive(Debug, Clone)]
pub struct SaveService {
    library_id: String,
    database: Arc<Database>,
    recovery: RecoveryStore,
    save_lock: Arc<Mutex<()>>,
}

impl SaveService {
    pub fn new(library_id: String, database: Arc<Database>, recovery: RecoveryStore) -> Self {
        Self {
            library_id,
            database,
            recovery,
            save_lock: Arc::new(Mutex::new(())),
        }
    }

    pub fn recovery_store(&self) -> &RecoveryStore {
        &self.recovery
    }

    pub fn save_note(&self, request: SaveNoteRequest) -> Result<SaveNoteResult, AppError> {
        self.save_note_with_fault(request, SaveFault::None)
    }

    pub fn save_note_with_fault(
        &self,
        request: SaveNoteRequest,
        fault: SaveFault,
    ) -> Result<SaveNoteResult, AppError> {
        let _guard = self.save_lock.lock().map_err(|_| AppError::PoisonedLock)?;
        let document = validate_document(&request.document_json)?;
        let document_json = serde_json::to_value(&document)?;
        let plain_text = derive_plain_text(&document);
        let markdown_snapshot = if request.markdown_snapshot.trim().is_empty() {
            format!("# {}\n\n{}\n", request.title, plain_text)
        } else {
            request.markdown_snapshot.clone()
        };
        let content_hash = hash_document(&document);

        let current = self.database.with_read(|connection| {
            connection
                .query_row(
                    "SELECT revision,title,content_hash,updated_at FROM notes WHERE id=?1 AND deleted_at IS NULL",
                    [&request.note_id],
                    |row| {
                        Ok((
                            row.get::<_, i64>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, String>(2)?,
                            row.get::<_, String>(3)?,
                        ))
                    },
                )
                .map_err(|error| match error {
                    rusqlite::Error::QueryReturnedNoRows => AppError::NotFound(request.note_id.clone()),
                    other => AppError::Database(other),
                })
        })?;
        if current.0 != request.base_revision {
            return Err(AppError::RevisionConflict {
                note_id: request.note_id.clone(),
                expected: request.base_revision,
                current: current.0,
            });
        }
        if current.1 == request.title && current.2 == content_hash {
            return Ok(SaveNoteResult {
                note_id: request.note_id,
                revision: current.0,
                updated_at: current.3,
                content_hash,
            });
        }

        let updated_at = Utc::now().to_rfc3339();

        self.recovery
            .put(&RecoveryRecord {
                library_id: self.library_id.clone(),
                note_id: request.note_id.clone(),
                base_revision: request.base_revision,
                client_transaction_id: request.client_transaction_id.clone(),
                title: request.title.clone(),
                document_json,
                markdown_snapshot: markdown_snapshot.clone(),
                content_hash: content_hash.clone(),
                created_at: updated_at.clone(),
            })
            .map_err(|error| AppError::RecoveryWriteFailed(Box::new(error)))?;

        if fault == SaveFault::BeforeCommit {
            return Err(AppError::InjectedFailure);
        }

        let result = self.database.with_write(|transaction| {
            save_in_transaction(transaction, &request)
        })?;

        self.recovery.remove(&request.note_id)?;
        Ok(result)
    }
}

/// Save an already prepared request inside its caller's transaction.
/// Integration operation receipts commit in the same transaction as the note.
pub(crate) fn save_in_transaction(
    transaction: &rusqlite::Transaction<'_>,
    request: &SaveNoteRequest,
) -> Result<SaveNoteResult, AppError> {
    let document = validate_document(&request.document_json)?;
    let serialized = serde_json::to_string(&document)?;
    let plain_text = derive_plain_text(&document);
    let content_hash = hash_document(&document);
    let markdown_snapshot = if request.markdown_snapshot.trim().is_empty() {
        format!("# {}\n\n{}\n", request.title, plain_text)
    } else {
        request.markdown_snapshot.clone()
    };
    let updated_at = Utc::now().to_rfc3339();
    let changed = transaction.execute(
                "UPDATE notes SET title=?1, document_json=?2, plain_text=?3,
                 content_hash=?4, markdown_snapshot=?5, schema_version=1, revision=revision+1, updated_at=?6
                 WHERE id=?7 AND revision=?8 AND deleted_at IS NULL",
                params![
                    request.title,
                    serialized,
                    plain_text,
                    content_hash,
                    markdown_snapshot,
                    updated_at,
                    request.note_id,
                    request.base_revision,
                ],
            )?;
    if changed != 1 {
        let current = transaction
            .query_row(
                "SELECT revision FROM notes WHERE id=?1 AND deleted_at IS NULL",
                [&request.note_id],
                |row| row.get(0),
            )
            .map_err(|error| match error {
                rusqlite::Error::QueryReturnedNoRows => AppError::NotFound(request.note_id.clone()),
                other => AppError::Database(other),
            })?;
        return Err(AppError::RevisionConflict {
            note_id: request.note_id.clone(),
            expected: request.base_revision,
            current,
        });
    }
    transaction.execute(
                "INSERT INTO note_versions(id,note_id,revision,title,markdown_snapshot,created_at) VALUES(?1,?2,?3,?4,?5,?6)",
                params![Uuid::new_v4().to_string(),request.note_id,request.base_revision+1,request.title,markdown_snapshot,updated_at],
            )?;
    Ok(SaveNoteResult {
        note_id: request.note_id.clone(),
        revision: request.base_revision + 1,
        updated_at: updated_at.clone(),
        content_hash: content_hash.clone(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::workspace_service::WorkspaceService;
    use crate::domain::note::UNCATEGORIZED_ID;
    use crate::infrastructure::database::Database;

    #[test]
    fn editable_inline_math_saves_reopens_and_preserves_legacy_formulas() {
        let directory = tempfile::tempdir().unwrap();
        let database = Arc::new(Database::open(&directory.path().join("math.db")).unwrap());
        let workspace = WorkspaceService::new(database.clone(), directory.path().join("attachments"));
        let service = SaveService::new(Uuid::new_v4().to_string(), database,
            RecoveryStore::new(directory.path().join("recovery")).unwrap());
        let note = workspace.create_note(None, "公式", None).unwrap();
        let mut revision = note.revision;
        // Legacy attr-only data and the editor's initialized/edited source must both persist.
        // Invalid LaTeX is still user content, not a reason to reject the whole note.
        for formula in [
            serde_json::json!({"type":"inlineMath","attrs":{"latex":"x"}}),
            serde_json::json!({"type":"inlineMath","attrs":{"latex":"x"},"content":[{"type":"text","text":"$x$"}]}),
            serde_json::json!({"type":"inlineMath","attrs":{"latex":"\\frac{"},"content":[{"type":"text","text":"$\\frac{$"}]}),
        ] {
            let document = serde_json::json!({"schemaVersion":1,"type":"doc","content":[{
                "type":"paragraph","attrs":{"blockId":Uuid::new_v4().to_string()},
                "content":[{"type":"text","text":"正文"},formula]
            }]});
            let request = SaveNoteRequest { note_id:note.id.clone(), base_revision:revision,
                client_transaction_id:Uuid::new_v4().to_string(), title:note.title.clone(),
                document_json:document.clone(), markdown_snapshot:"# 公式\n\n正文\n".into() };
            let saved = service.save_note(request.clone()).unwrap();
            revision = saved.revision;
            let loaded = workspace.get_note(&note.id).unwrap();
            assert_eq!(loaded.document, validate_document(&document).unwrap());
            let unchanged = service.save_note(SaveNoteRequest { base_revision:revision,
                client_transaction_id:Uuid::new_v4().to_string(), ..request }).unwrap();
            assert_eq!(unchanged.revision, revision);
        }
        let invalid = serde_json::json!({"schemaVersion":1,"type":"doc","content":[{
            "type":"paragraph","attrs":{"blockId":Uuid::new_v4().to_string()},
            "content":[{"type":"inlineMath","content":[{"type":"paragraph"}]}]
        }]});
        assert!(validate_document(&invalid).is_err());
    }

    #[test]
    fn interrupted_large_save_keeps_a_complete_recoverable_draft_and_original_revision() {
        let directory = tempfile::tempdir().unwrap();
        let database = Arc::new(Database::open(&directory.path().join("coolnote.db")).unwrap());
        let recovery = RecoveryStore::new(directory.path().join("recovery")).unwrap();
        let workspace = WorkspaceService::new(database.clone(), directory.path().join("attachments"));
        let note = workspace.create_note(None, "原稿", None).unwrap();
        let service = SaveService::new(Uuid::new_v4().to_string(), database, recovery.clone());
        let content=(0..5000).map(|_|serde_json::json!({"type":"paragraph","attrs":{"blockId":Uuid::new_v4().to_string()},"content":[{"type":"text","text":"完整的恢复内容"}]})).collect::<Vec<_>>();
        let document=serde_json::json!({"schemaVersion":1,"type":"doc","content":content});
        let request=SaveNoteRequest{note_id:note.id.clone(),base_revision:note.revision,client_transaction_id:Uuid::new_v4().to_string(),title:"修改后".into(),document_json:document.clone(),markdown_snapshot:"# 修改后\n\n完整的恢复内容\n".into()};
        assert!(matches!(service.save_note_with_fault(request.clone(),SaveFault::BeforeCommit),Err(AppError::InjectedFailure)));
        let draft=recovery.get(&note.id).unwrap().unwrap();
        let restored=validate_document(&draft.document_json).unwrap();
        assert_eq!(restored.content.len(),5000);
        assert_eq!(draft.markdown_snapshot,request.markdown_snapshot);
        assert_eq!(workspace.get_note(&note.id).unwrap().revision,note.revision);
        assert_eq!(workspace.get_note(&note.id).unwrap().title,"原稿");
        let saved=service.save_note(request).unwrap();
        assert_eq!(saved.revision,note.revision+1);
        assert!(recovery.get(&note.id).unwrap().is_none());
        assert_eq!(workspace.get_note(&note.id).unwrap().document.content.len(),5000);
    }

    #[test]
    fn identical_save_keeps_revision_and_updated_at() {
        let directory = tempfile::tempdir().expect("temporary library");
        let database =
            Arc::new(Database::open(&directory.path().join("coolnote.db")).expect("database"));
        let recovery =
            RecoveryStore::new(directory.path().join("recovery")).expect("recovery store");
        database.with_write(|transaction| {
            transaction.execute(
                "INSERT OR IGNORE INTO categories(id,parent_id,name,icon_name,color,sort_order,created_at,updated_at,deleted_at)
                 VALUES(?1,NULL,'未分类','folder','#1687e8',0,'now','now',NULL)",
                [UNCATEGORIZED_ID],
            )?;
            Ok(())
        }).expect("uncategorized category");
        let workspace =
            WorkspaceService::new(database.clone(), directory.path().join("attachments"));
        let note = workspace
            .create_note(None, "未修改笔记", None)
            .expect("note");
        let service = SaveService::new(Uuid::new_v4().to_string(), database, recovery);
        let saved = service
            .save_note(SaveNoteRequest {
                note_id: note.id.clone(),
                base_revision: note.revision,
                client_transaction_id: Uuid::new_v4().to_string(),
                title: note.title.clone(),
                document_json: serde_json::to_value(&note.document).expect("document json"),
                markdown_snapshot: format!("# {}\n\n{}\n", note.title, note.plain_text),
            })
            .expect("idempotent save");

        assert_eq!(saved.revision, note.revision);
        assert_eq!(saved.updated_at, note.updated_at);
        assert_eq!(
            workspace
                .get_note(&note.id)
                .expect("reloaded note")
                .updated_at,
            note.updated_at
        );
    }
}
