use std::{
    env,
    error::Error,
    fs,
    io::{self, BufRead, Write},
    path::PathBuf,
    sync::Arc,
};

use localhost_core::{
    ExecutionTarget, Id, Key, KeyClash, Link, LocalhostError, LogStore, NewService, Origin,
    OutputLine, ProjectChanges, ProjectDocument, ProjectLibrary, SecretStore, ServiceChanges,
    ServiceSuggestion, SystemSecretStore, Targets,
};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::mpsc;

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const ORIGIN: Origin = Origin::MainWindow;
const LOG_LIMIT: usize = 150;

struct ElectermSecrets(SystemSecretStore);

impl SecretStore for ElectermSecrets {
    fn value(&self, account: &str) -> std::result::Result<Option<String>, LocalhostError> {
        self.0.value(&format!("electerm:{account}"))
    }

    fn set_value(&self, value: &str, account: &str) -> std::result::Result<(), LocalhostError> {
        self.0.set_value(value, &format!("electerm:{account}"))
    }

    fn remove_value(&self, account: &str) -> std::result::Result<(), LocalhostError> {
        self.0.remove_value(&format!("electerm:{account}"))
    }
}

#[derive(Deserialize)]
struct Request {
    id: u64,
    #[serde(flatten)]
    operation: Operation,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", rename_all_fields = "camelCase")]
enum Operation {
    Snapshot,
    Listeners,
    Logs {
        service_id: Id,
    },
    AddProject {
        name: String,
        path: String,
        key: Option<Key>,
        #[serde(default)]
        services: Vec<ServiceSuggestion>,
    },
    ScanFolder {
        path: String,
    },
    EditProject {
        project_id: Id,
        name: String,
        path: String,
        key: Key,
    },
    RemoveProject {
        project_id: Id,
    },
    AddService {
        project_id: Id,
        fields: ServiceFields,
    },
    EditService {
        service_id: Id,
        fields: ServiceFields,
    },
    RemoveService {
        service_id: Id,
    },
    Start {
        service_id: Id,
    },
    Stop {
        service_id: Id,
    },
    Restart {
        service_id: Id,
    },
    StartAll {
        project_id: Id,
    },
    StopAll {
        project_id: Id,
    },
    PreviewImport {
        yaml: String,
        folder: String,
    },
    ConfirmImport,
    CancelImport,
    SetSecret {
        layer: SecretLayer,
        id: Id,
        name: String,
        value: String,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum SecretLayer {
    Project,
    Service,
    Profile,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServiceFields {
    name: String,
    key: Option<Key>,
    working_directory: String,
    command_line: String,
    dependencies: Vec<Id>,
    port: Option<i64>,
}

struct Bridge {
    library: Arc<ProjectLibrary>,
    targets: Targets,
    pending_import: Option<ProjectDocument>,
    secrets: Arc<ElectermSecrets>,
    stored_logs: LogStore,
    last_history: Option<(Id, Value)>,
}

impl Bridge {
    async fn run(&mut self, operation: Operation) -> Result<Value> {
        let library = &self.library;
        let targets = &self.targets;
        Ok(match operation {
            Operation::Snapshot => {
                let projects = library.projects();
                let statuses: Vec<_> = projects
                    .iter()
                    .flat_map(|p| &p.services)
                    .map(|service| {
                        let status = targets.status(service.id);
                        let run = status.run.as_ref();
                        json!({
                            "serviceId": status.service_id, "state": status.state,
                            "port": run.and_then(|run| run.port),
                            "failure": run.and_then(|run| run.failure.as_ref()).map(ToString::to_string)
                        })
                    })
                    .collect();
                json!({ "projects": projects, "statuses": statuses })
            }
            Operation::Listeners => {
                let projects = library.projects();
                let listeners: Vec<_> = targets
                    .listeners()
                    .await
                    .into_iter()
                    .map(|(_, listener)| {
                        json!({ "pid": listener.pid, "name": listener.name, "ports": listener.ports,
                        "owner": listener.owner_description(&projects) })
                    })
                    .collect();
                json!(listeners)
            }
            Operation::Logs { service_id } => {
                library.service(service_id)?;
                if let Some(lines) = targets.recent_local_lines(service_id, LOG_LIMIT).await? {
                    log_payload(lines)
                } else if let Some((_, lines)) = self
                    .last_history
                    .as_ref()
                    .filter(|(id, _)| *id == service_id)
                {
                    lines.clone()
                } else {
                    let mut lines = self.stored_logs.stored_lines(service_id);
                    lines.drain(..lines.len().saturating_sub(LOG_LIMIT));
                    let lines = log_payload(lines);
                    self.last_history = Some((service_id, lines.clone()));
                    lines
                }
            }
            Operation::ScanFolder { path } => {
                let path = localhost_core::existing_project_folder(&path)?;
                json!(
                    targets
                        .scan_folder(&ExecutionTarget::ThisMachine, &path)
                        .await?
                )
            }
            Operation::AddProject {
                name,
                path,
                key,
                services,
            } => {
                let path = localhost_core::existing_project_folder(&path)?;
                let key = key.unwrap_or_else(|| {
                    localhost_core::suggested_project_key(&library.projects(), &name, None)
                });
                let services = services.into_iter().map(NewService::from).collect();
                json!(library.add_project(&name, key, &path, services, ORIGIN)?)
            }
            Operation::EditProject {
                project_id,
                name,
                path,
                key,
            } => json!(library.edit_project(
                project_id,
                ProjectChanges {
                    name: Some(name),
                    path: Some(path),
                    key: Some(key),
                    ..Default::default()
                },
                ORIGIN,
            )?),
            Operation::AddService { project_id, fields } => {
                let project = library.project(project_id)?;
                let key = fields
                    .key
                    .unwrap_or_else(|| project.suggested_service_key(&fields.name, None));
                let service = NewService {
                    name: fields.name,
                    key,
                    working_directory: fields.working_directory,
                    command_line: fields.command_line,
                    port: fields.port,
                    url: None,
                    port_can_change: false,
                    is_excluded_from_start_all: false,
                    dependency_keys: vec![],
                    python_environment: None,
                    run_before: None,
                };
                json!(library.add_service(
                    project_id,
                    service,
                    vec![],
                    fields.dependencies,
                    ORIGIN
                )?)
            }
            Operation::EditService { service_id, fields } => json!(library.edit_service(
                service_id,
                ServiceChanges {
                    key: fields.key,
                    name: Some(fields.name),
                    working_directory: Some(fields.working_directory),
                    command_line: Some(fields.command_line),
                    dependencies: Some(fields.dependencies),
                    port: Some(fields.port),
                    ..Default::default()
                },
                ORIGIN,
            )?),
            Operation::RemoveProject { project_id } => {
                localhost_core::editing::remove_project(library, targets, project_id, ORIGIN)
                    .await?;
                self.last_history = None;
                Value::Null
            }
            Operation::RemoveService { service_id } => {
                localhost_core::editing::remove_service(library, targets, service_id, ORIGIN)
                    .await?;
                self.last_history = None;
                Value::Null
            }
            Operation::Start { service_id } => {
                json!(targets.start(service_id, None, ORIGIN).await?)
            }
            Operation::Stop { service_id } => json!(targets.stop(service_id, ORIGIN).await?),
            Operation::Restart { service_id } => json!(targets.restart(service_id, ORIGIN).await?),
            Operation::StartAll { project_id } => {
                targets.start_all(project_id, ORIGIN).await?;
                Value::Null
            }
            Operation::StopAll { project_id } => {
                targets.stop_all(project_id, ORIGIN).await?;
                Value::Null
            }
            Operation::PreviewImport { yaml, folder } => {
                self.pending_import = None;
                let folder = localhost_core::existing_project_folder(&folder)?;
                let document = ProjectDocument::from_yaml_for_local_folder(&yaml, &folder)?;
                let preview = json!({
                    "name": document.name(), "key": library.free_project_key(document.key()),
                    "folder": document.path(),
                    "services": document.services().iter().map(|service| json!({
                        "name": service.name, "command": service.command_line,
                        "before": service.run_before, "workingDirectory": service.working_directory,
                        "dependencies": service.dependencies, "port": service.port
                    })).collect::<Vec<_>>()
                });
                self.pending_import = Some(document);
                preview
            }
            Operation::ConfirmImport => {
                let document = self
                    .pending_import
                    .as_ref()
                    .ok_or("Preview the project before importing")?;
                let project = library.import_project(document, Some(KeyClash::KeepBoth), ORIGIN)?;
                self.pending_import = None;
                json!(project)
            }
            Operation::CancelImport => {
                self.pending_import = None;
                Value::Null
            }
            Operation::SetSecret {
                layer,
                id,
                name,
                value,
            } => {
                use localhost_core::VariableLayer;
                let layer = match layer {
                    SecretLayer::Project => VariableLayer::Project(id),
                    SecretLayer::Service => VariableLayer::Service(id),
                    SecretLayer::Profile => VariableLayer::Profile(id),
                };
                library.is_secret_set(&name, layer)?;
                self.secrets
                    .set_value(&value, &layer.secret_account(&name))?;
                Value::Null
            }
        })
    }
}

fn log_payload(mut lines: Vec<OutputLine>) -> Value {
    for line in &mut lines {
        let mut limit = line.text.len().min(4096);
        if line.text.len() > limit {
            while !line.text.is_char_boundary(limit) {
                limit -= 1;
            }
            line.text.truncate(limit);
            line.text.push('…');
        }
    }
    json!(lines)
}

#[tokio::main]
async fn main() -> Result<()> {
    let root = PathBuf::from(env::args_os().nth(1).ok_or("Storage directory required")?);
    fs::create_dir_all(&root)?;
    let _lock = localhost_core::remote::shared::lock(&root)?
        .ok_or("Another electerm instance is using this localhost workspace")?;
    let secrets = Arc::new(ElectermSecrets(SystemSecretStore::new()));
    let library = Arc::new(ProjectLibrary::open(&root, secrets.clone())?);
    let targets = Targets::open(
        library.clone(),
        &root,
        Default::default(),
        Box::new(|_| Link::InProcess),
    );
    let mut bridge = Bridge {
        library,
        targets,
        pending_import: None,
        secrets,
        stored_logs: LogStore::new(&root),
        last_history: None,
    };
    let (sender, mut receiver) = mpsc::channel(32);
    std::thread::spawn(move || {
        for line in io::stdin()
            .lock()
            .lines()
            .map_while(std::result::Result::ok)
        {
            if sender.blocking_send(line).is_err() {
                break;
            }
        }
    });
    while let Some(line) = receiver.recv().await {
        let request = serde_json::from_str::<Request>(&line);
        let reply = match request {
            Ok(request) => match bridge.run(request.operation).await {
                Ok(value) => json!({ "id": request.id, "value": value }),
                Err(error) => json!({ "id": request.id, "error": error.to_string() }),
            },
            Err(error) => {
                let id = serde_json::from_str::<Value>(&line)
                    .ok()
                    .and_then(|event| event["id"].as_u64());
                json!({ "id": id, "error": error.to_string() })
            }
        };
        let mut stdout = io::stdout().lock();
        if writeln!(stdout, "{reply}")
            .and_then(|_| stdout.flush())
            .is_err()
        {
            break;
        }
    }
    bridge.targets.stop_every_run(ORIGIN).await;
    Ok(())
}
