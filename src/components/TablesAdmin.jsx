import { useState } from "react";
import { friendlyError } from "../services/rpcErrors.js";

// CRUD de mesas da noite, reaproveitando a interação do PlayerAdmin (input +
// adicionar, edição inline com Enter/Escape) mais o interruptor de ativa e o
// "Remover" via requestConfirm. Nome duplicado vem do banco como
// mesa_ja_existe (ou 23505 cru da pool_tables_name_idx) e o dicionário de
// erros traduz. O log de auditoria é gravado pela própria RPC.
export function TablesAdmin({ tables, addTable, updateTable, deleteTable, showToast, requestConfirm }) {
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editingName, setEditingName] = useState("");
  const [savingId, setSavingId] = useState("");

  const submit = async () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    try {
      const table = await addTable(cleanName);
      setName("");
      showToast(`${table.name} criada`);
    } catch (error) {
      showToast(friendlyError(error));
    }
  };

  const startEditing = (table) => {
    setEditingId(table.id);
    setEditingName(table.name);
  };
  const cancelEditing = () => {
    setEditingId("");
    setEditingName("");
  };
  const saveEditing = async (table) => {
    const cleanName = editingName.trim();
    if (!cleanName) return;
    try {
      setSavingId(table.id);
      const updated = await updateTable(table.id, { name: cleanName });
      cancelEditing();
      showToast(`${updated.name} atualizada`);
    } catch (error) {
      showToast(friendlyError(error));
    } finally {
      setSavingId("");
    }
  };

  const toggleActive = async (table) => {
    try {
      const updated = await updateTable(table.id, { active: !table.active });
      showToast(updated.active ? `${updated.name} ativada` : `${updated.name} desativada`);
    } catch (error) {
      showToast(friendlyError(error));
    }
  };

  const removeTable = async (table) => {
    const confirmed = await requestConfirm?.({
      title: "Remover mesa?",
      message: "As partidas jogadas nessa mesa ficam sem mesa registrada.",
      confirmLabel: "Remover mesa",
    });
    if (!confirmed) return;
    try {
      await deleteTable(table.id);
      showToast("Mesa removida");
    } catch (error) {
      showToast(friendlyError(error));
    }
  };

  return (
    <div className="card">
      <div className="row2 admin-add-row">
        <input
          className="search no-margin"
          placeholder="nome da mesa"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && submit()}
        />
        <button className="btn chalk small auto-btn" onClick={submit}>Adicionar</button>
      </div>
      {tables.length ? (
        <div className="player-list">
          {tables.map((table) => {
            const editing = editingId === table.id;
            return (
              <div className={`player-admin-row table-admin-row ${editing ? "editing" : ""}`} key={table.id}>
                {editing ? (
                  <>
                    <input
                      className="search no-margin player-edit-input"
                      value={editingName}
                      autoFocus
                      onChange={(event) => setEditingName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") saveEditing(table);
                        if (event.key === "Escape") cancelEditing();
                      }}
                    />
                    <button className="btn chalk small player-row-action" disabled={savingId === table.id} onClick={() => saveEditing(table)}>{savingId === table.id ? "Salvando..." : "Salvar"}</button>
                    <button className="btn ghost small player-row-action" onClick={cancelEditing}>Cancelar</button>
                  </>
                ) : (
                  <>
                    <div className="player-admin-main">
                      <strong>{table.name}</strong>
                      <span>{table.active ? "mesa ativa" : "mesa inativa"}</span>
                    </div>
                    <button
                      className={`switch ${table.active ? "on" : ""}`}
                      type="button"
                      role="switch"
                      aria-checked={table.active}
                      onClick={() => toggleActive(table)}
                    >
                      <span />
                    </button>
                    <button className="btn ghost small player-row-action" onClick={() => startEditing(table)}>Editar</button>
                    <button className="btn ghost small player-row-action" onClick={() => removeTable(table)}>Remover</button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      ) : <div className="muted-text">Cadastre as mesas da noite aqui.</div>}
    </div>
  );
}
