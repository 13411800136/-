import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { KeyRound, Link2, Pencil, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/hooks';
import { RoleBadge } from '../../components/ui';
import type { Role } from '../../lib/types';
import {
  Alert,
  Button,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Tabs,
  TextInput,
  useToast
} from '../../components/ui';

type Entity = 'customers' | 'suppliers' | 'parts' | 'users' | 'departments';
type MasterEntity = Exclude<Entity, 'departments'>;

const CATEGORY_LABELS: Record<string, string> = {
  PRODUCTION: '效率验证',
  LOGISTICS: '物流',
  QC: '品控',
  PACKING: '包装'
};

const ROLE_LABELS: Record<string, string> = {
  ADMIN: '管理员',
  ...CATEGORY_LABELS
};

interface CustomerRow {
  id: string;
  code: string;
  name: string;
  contact: string;
  taxNo?: string;
  address?: string;
  active: boolean;
  createdAt: string;
}
interface PartRow {
  id: string;
  code: string;
  name: string;
  spec: string;
  unit: string;
  active: boolean;
  createdAt: string;
}
interface UserRow {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  departmentId: string | null;
  departmentName: string | null;
  departmentCategory: string | null;
  active: boolean;
  deviceControlEnabled?: boolean;
  createdAt: string;
}
interface DepartmentRow {
  id: string;
  code: string;
  name: string;
  category: string;
  active: boolean;
}

export function MasterDataPage() {
  useDocumentTitle('基础数据');
  const toast = useToast();
  const [params] = useSearchParams();
  const initialTab = (params.get('tab') ?? 'customers') as Entity;
  const [tab, setTab] = useState<Entity>(initialTab);
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [modal, setModal] = useState<
    | { mode: 'create'; entity: MasterEntity }
    | { mode: 'edit'; entity: 'customers' | 'suppliers' | 'parts'; record: CustomerRow | PartRow }
    | null
  >(null);
  const [departmentModal, setDepartmentModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [supplierPart, setSupplierPart] = useState<PartRow | null>(null);
  const [resettingUser, setResettingUser] = useState<UserRow | null>(null);

  useEffect(() => {
    const nextTab = params.get('tab');
    const nextQuery = params.get('q');
    if (nextTab) setTab(nextTab as Entity);
    if (nextQuery !== null) setSearch(nextQuery);
  }, [params]);

  const customers = useAsync<{ items: CustomerRow[] }>(() => api.get('/customers'), []);
  const suppliers = useAsync<{ items: CustomerRow[] }>(() => api.get('/suppliers'), []);
  const parts = useAsync<{ items: PartRow[] }>(() => api.get('/parts'), []);
  const users = useAsync<{ items: UserRow[] }>(() => api.get('/users'), []);
  const departments = useAsync<{ items: DepartmentRow[] }>(() => api.get('/departments'), []);

  const reloadAll = () => {
    customers.reload();
    suppliers.reload();
    parts.reload();
    users.reload();
  };

  const toggleActive = async (entity: Entity, row: CustomerRow | PartRow | UserRow) => {
    try {
      await api.patch(`/${entity}/${row.id}`, { active: !row.active });
      const label = 'displayName' in row ? row.displayName : row.name;
      toast.success(row.active ? '已停用' : '已启用', label);
      reloadAll();
    } catch (reason) {
      toast.error('操作失败', errorMessage(reason));
    }
  };

  const filter = <T extends { name?: string; displayName?: string; code?: string }>(rows: T[]) => {
    if (!search.trim()) return rows;
    const needle = search.trim().toLowerCase();
    return rows.filter((row) =>
      `${row.name ?? ''}${row.displayName ?? ''}${row.code ?? ''}`.toLowerCase().includes(needle)
    );
  };

  const current =
    tab === 'customers'
      ? customers
      : tab === 'suppliers'
        ? suppliers
        : tab === 'parts'
          ? parts
          : tab === 'departments'
            ? departments
            : users;

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow="MASTER DATA"
        title="基础数据"
        description="客户、供应商、配件与员工账号。停用不会删除历史，已被业务引用的数据不能物理删除。"
        actions={
          <Button
            icon={tab === 'users' ? <UserPlus size={16} /> : <Plus size={16} />}
            onClick={() => {
              if (tab === 'departments') setDepartmentModal(true);
              else setModal({ mode: 'create', entity: tab });
            }}
          >
            {tab === 'users' ? '新增员工账号' : tab === 'departments' ? '新增部门' : '新增记录'}
          </Button>
        }
      />

      <div className="master-toolbar">
        <Tabs
          items={[
            { value: 'customers', label: '客户', count: customers.data?.items.length },
            { value: 'suppliers', label: '供应商', count: suppliers.data?.items.length },
            { value: 'parts', label: '配件', count: parts.data?.items.length },
            { value: 'departments', label: '部门', count: departments.data?.items.length },
            { value: 'users', label: '员工账号', count: users.data?.items.length }
          ]}
          value={tab}
          onChange={(value) => setTab(value as Entity)}
        />
        <div className="filter-search master-search">
          <Search size={16} />
          <TextInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="按编码、名称或姓名筛选"
          />
        </div>
      </div>

      {current.loading && !current.data ? (
        <LoadingState rows={6} />
      ) : current.error && !current.data ? (
        <ErrorState error={current.error} onRetry={current.reload} />
      ) : tab === 'customers' || tab === 'suppliers' ? (
        <ContactTable
          entity={tab}
          rows={filter((tab === 'customers' ? customers.data?.items : suppliers.data?.items) ?? [])}
          onEdit={(record) => setModal({ mode: 'edit', entity: tab, record })}
          onToggle={(row) => void toggleActive(tab, row)}
        />
      ) : tab === 'parts' ? (
        <PartsTable
          rows={filter(parts.data?.items ?? [])}
          onEdit={(record) => setModal({ mode: 'edit', entity: 'parts', record })}
          onToggle={(row) => void toggleActive('parts', row)}
          onSuppliers={(row) => setSupplierPart(row)}
        />
      ) : tab === 'departments' ? (
        <DepartmentsTable rows={filter(departments.data?.items ?? [])} />
      ) : (
        <UsersTable
          rows={filter(users.data?.items ?? [])}
          onEdit={(row) => setEditingUser(row)}
          onReset={(row) => setResettingUser(row)}
          onToggle={(row) => void toggleActive('users', row)}
        />
      )}

      {modal ? (
        <MasterModal
          state={modal}
          departments={departments.data?.items ?? []}
          onClose={() => setModal(null)}
          onDone={() => {
            setModal(null);
            reloadAll();
          }}
        />
      ) : null}
      {resettingUser ? (
        <ResetPasswordModal
          user={resettingUser}
          onClose={() => setResettingUser(null)}
          onDone={() => {
            setResettingUser(null);
            users.reload();
          }}
        />
      ) : null}
      {editingUser ? (
        <UserEditModal
          user={editingUser}
          departments={departments.data?.items ?? []}
          onClose={() => setEditingUser(null)}
          onDone={() => {
            setEditingUser(null);
            users.reload();
          }}
        />
      ) : null}
      {departmentModal ? (
        <DepartmentModal
          onClose={() => setDepartmentModal(false)}
          onDone={() => {
            setDepartmentModal(false);
            departments.reload();
          }}
        />
      ) : null}
      {supplierPart ? (
        <PartSuppliersModal
          part={supplierPart}
          suppliers={suppliers.data?.items ?? []}
          onClose={() => setSupplierPart(null)}
          onDone={() => {
            setSupplierPart(null);
            parts.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function ContactTable({
  entity,
  rows,
  onEdit,
  onToggle
}: {
  entity: 'customers' | 'suppliers';
  rows: CustomerRow[];
  onEdit: (row: CustomerRow) => void;
  onToggle: (row: CustomerRow) => void;
}) {
  if (rows.length === 0) return <EmptyState title={`没有${entity === 'customers' ? '客户' : '供应商'}`} description="点击右上角新增一条合成记录。" />;
  return (
    <div className="table-wrap card-table">
      <table className="data-table">
        <thead>
          <tr>
            <th>编码</th>
            <th>{entity === 'customers' ? '客户名称' : '供应商名称'}</th>
            <th>联系方式</th>
            {entity === 'customers' ? <th>税号（选填）</th> : null}
            {entity === 'customers' ? <th>地址（选填）</th> : null}
            <th>状态</th>
            <th>创建时间</th>
            <th className="actions-col">操作</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="mono">{row.code}</td>
              <td>
                <strong>{row.name}</strong>
              </td>
              <td className="muted">{row.contact || '—'}</td>
              {entity === 'customers' ? <td className="muted">{row.taxNo || '—'}</td> : null}
              {entity === 'customers' ? <td className="muted">{row.address || '—'}</td> : null}
              <td>{row.active ? <span className="soft-badge">启用</span> : <span className="soft-badge soft-badge-off">停用</span>}</td>
              <td className="muted">{fmtDateTime(row.createdAt)}</td>
              <td>
                <div className="row-actions">
                  <button type="button" className="icon-button" onClick={() => onEdit(row)} aria-label="编辑">
                    <Pencil size={15} />
                  </button>
                  <Button size="sm" variant={row.active ? 'ghost' : 'secondary'} onClick={() => onToggle(row)}>
                    {row.active ? '停用' : '启用'}
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PartsTable({
  rows,
  onEdit,
  onToggle,
  onSuppliers
}: {
  rows: PartRow[];
  onEdit: (row: PartRow) => void;
  onToggle: (row: PartRow) => void;
  onSuppliers: (row: PartRow) => void;
}) {
  if (rows.length === 0) return <EmptyState title="没有配件" description="配件是采购与库存台账的基础。" />;
  return (
    <div className="table-wrap card-table">
      <table className="data-table">
        <thead>
          <tr>
            <th>编码</th>
            <th>配件名称</th>
            <th>规格</th>
            <th>单位</th>
            <th>状态</th>
            <th className="actions-col">操作</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="mono">{row.code}</td>
              <td>
                <strong>{row.name}</strong>
              </td>
              <td className="muted">{row.spec || '—'}</td>
              <td>{row.unit}</td>
              <td>{row.active ? <span className="soft-badge">启用</span> : <span className="soft-badge soft-badge-off">停用</span>}</td>
              <td>
                <div className="row-actions">
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => onSuppliers(row)}
                    aria-label="供应关系"
                    title="维护供应商、参考价与交期"
                  >
                    <Link2 size={15} />
                  </button>
                  <button type="button" className="icon-button" onClick={() => onEdit(row)} aria-label="编辑">
                    <Pencil size={15} />
                  </button>
                  <Button size="sm" variant={row.active ? 'ghost' : 'secondary'} onClick={() => onToggle(row)}>
                    {row.active ? '停用' : '启用'}
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UsersTable({
  rows,
  onEdit,
  onReset,
  onToggle
}: {
  rows: UserRow[];
  onEdit: (row: UserRow) => void;
  onReset: (row: UserRow) => void;
  onToggle: (row: UserRow) => void;
}) {
  if (rows.length === 0) return <EmptyState title="没有员工账号" description="新增合成员工账号并分配部门与角色。" />;
  return (
    <div className="table-wrap card-table">
      <table className="data-table">
        <thead>
          <tr>
            <th>账号</th>
            <th>姓名</th>
            <th>角色</th>
            <th>部门</th>
            <th>状态</th>
            <th>创建时间</th>
            <th className="actions-col">操作</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="mono">{row.username}</td>
              <td>
                <strong>{row.displayName}</strong>
              </td>
              <td>
                <RoleBadge role={row.role} />
              </td>
              <td className="muted">{row.departmentName ?? '—'}</td>
              <td>{row.active ? <span className="soft-badge">启用</span> : <span className="soft-badge soft-badge-off">停用</span>}</td>
              <td className="muted">{fmtDateTime(row.createdAt)}</td>
              <td>
                <div className="row-actions">
                  <button type="button" className="icon-button" onClick={() => onEdit(row)} aria-label="编辑员工">
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-button reset-password-button"
                    onClick={() => onReset(row)}
                    aria-label={`重置 ${row.displayName} 的密码`}
                    title="重置密码（无法查看原密码）"
                  >
                    <KeyRound size={15} />
                  </button>
                  <Button size="sm" variant={row.active ? 'ghost' : 'secondary'} onClick={() => onToggle(row)}>
                    {row.active ? '停用并撤销会话' : '启用'}
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DepartmentsTable({ rows }: { rows: DepartmentRow[] }) {
  if (rows.length === 0) return <EmptyState title="没有部门" description="新增生产、物流、品控或包装部门后，可在下发任务时选择。" />;
  return (
    <div className="table-wrap card-table">
      <table className="data-table">
        <thead>
          <tr>
            <th>部门编码</th>
            <th>部门名称</th>
            <th>类别</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="mono">{row.code}</td>
              <td>
                <strong>{row.name}</strong>
              </td>
              <td>{CATEGORY_LABELS[row.category] ?? row.category}</td>
              <td>{row.active ? <span className="soft-badge">启用</span> : <span className="soft-badge soft-badge-off">停用</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DepartmentModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('PRODUCTION');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!name.trim()) return setError('请填写部门名称');
    setSubmitting(true);
    setError(null);
    try {
      await api.post('/departments', { name: name.trim(), category });
      toast.success('部门已创建', '下发生产任务时可以选择该部门');
      onDone();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="新增部门"
      subtitle="生产部门可以承接多个并行的生产任务，提高完成效率"
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button loading={submitting} onClick={() => void submit()}>
            保存
          </Button>
        </>
      }
    >
      <div className="stack">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field label="部门名称" required>
          <TextInput value={name} onChange={(event) => setName(event.target.value)} placeholder="例如 生产三部" maxLength={40} />
        </Field>
        <Field label="部门类别" required>
          <Select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="PRODUCTION">生产</option>
            <option value="LOGISTICS">物流</option>
            <option value="QC">品控</option>
            <option value="PACKING">包装</option>
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

function MasterModal({
  state,
  departments,
  onClose,
  onDone
}: {
  state:
    | { mode: 'create'; entity: MasterEntity }
    | { mode: 'edit'; entity: 'customers' | 'suppliers' | 'parts'; record: CustomerRow | PartRow };
  departments: DepartmentRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const isEdit = state.mode === 'edit';
  const record = isEdit ? state.record : null;
  const entity = state.entity;
  const [code, setCode] = useState(!isEdit && entity !== 'users' ? '' : (record as CustomerRow | PartRow | null)?.code ?? '');
  const [name, setName] = useState((record as CustomerRow | PartRow | null)?.name ?? '');
  const [contact, setContact] = useState(state.mode === 'edit' && state.entity !== 'parts' ? (state.record as CustomerRow).contact : '');
  const [taxNo, setTaxNo] = useState(state.mode === 'edit' && state.entity === 'customers' ? (state.record as CustomerRow).taxNo ?? '' : '');
  const [address, setAddress] = useState(state.mode === 'edit' && state.entity === 'customers' ? (state.record as CustomerRow).address ?? '' : '');
  const [spec, setSpec] = useState(state.mode === 'edit' && state.entity === 'parts' ? (state.record as PartRow).spec : '');
  const [unit, setUnit] = useState(state.mode === 'edit' && state.entity === 'parts' ? (state.record as PartRow).unit : '件');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<Role>('PRODUCTION');
  const [departmentId, setDepartmentId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const roleDepartmentCategory: Record<Exclude<Role, 'ADMIN'>, string> = {
    PRODUCTION: 'PRODUCTION',
    LOGISTICS: 'LOGISTICS',
    QC: 'QC',
    PACKING: 'PACKING'
  };

  const submit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      if (entity === 'users') {
        if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) throw new Error('账号需为 3-32 位字母、数字或下划线');
        if (!displayName.trim()) throw new Error('请填写姓名');
        if (password.length < 8) throw new Error('初始密码至少 8 位');
        if (role !== 'ADMIN' && !departmentId) throw new Error('现场角色必须选择部门');
        await api.post('/users', {
          username,
          displayName: displayName.trim(),
          role,
          departmentId: role === 'ADMIN' ? null : departmentId,
          password
        });
        toast.success('员工账号已创建', '请通过受控渠道告知本人初始密码');
      } else if (isEdit) {
        const body =
          entity === 'parts'
            ? { name: name.trim(), spec: spec.trim(), unit: unit.trim() }
            : entity === 'customers'
              ? { name: name.trim(), contact: contact.trim(), taxNo: taxNo.trim(), address: address.trim() }
              : { name: name.trim(), contact: contact.trim() };
        await api.patch(`/${entity}/${record!.id}`, body);
        toast.success('基础数据已更新', '历史单据仍保留原快照');
      } else {
        const body =
          entity === 'parts'
            ? { code: code.trim(), name: name.trim(), spec: spec.trim(), unit: unit.trim() }
            : entity === 'customers'
              ? { code: code.trim(), name: name.trim(), contact: contact.trim(), taxNo: taxNo.trim(), address: address.trim() }
              : { code: code.trim(), name: name.trim(), contact: contact.trim() };
        await api.post(`/${entity}`, body);
        toast.success('记录已创建');
      }
      onDone();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSubmitting(false);
    }
  };

  const title =
    entity === 'users'
      ? '新增员工账号'
      : isEdit
        ? '编辑基础数据'
        : entity === 'customers'
          ? '新增客户'
          : entity === 'suppliers'
            ? '新增供应商'
            : '新增配件';

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      subtitle="所有记录均为合成演示数据；停用不会删除历史。"
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button loading={submitting} onClick={() => void submit()}>
            保存
          </Button>
        </>
      }
    >
      <div className="stack">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {entity === 'users' ? (
          <div className="form-grid">
            <Field label="登录账号" required hint="3-32 位字母、数字或下划线">
              <TextInput value={username} onChange={(event) => setUsername(event.target.value)} />
            </Field>
            <Field label="姓名" required>
              <TextInput value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
            </Field>
            <Field label="角色" required>
              <Select
                value={role}
                onChange={(event) => {
                  setRole(event.target.value as Role);
                  setDepartmentId('');
                }}
              >
                <option value="ADMIN">管理员</option>
                <option value="LOGISTICS">物流</option>
                <option value="PRODUCTION">生产</option>
                <option value="QC">品控</option>
                <option value="PACKING">包装</option>
              </Select>
            </Field>
            <Field label="所属部门" required={role !== 'ADMIN'}>
              <Select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} disabled={role === 'ADMIN'}>
                <option value="">{role === 'ADMIN' ? '管理员不绑定现场部门' : '请选择部门'}</option>
                {departments
                  .filter((department) => department.active && (role === 'ADMIN' || department.category === roleDepartmentCategory[role as Exclude<Role, 'ADMIN'>]))
                  .map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="初始密码" required hint="至少 8 位；不会写入浏览器存储">
              <TextInput type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
            </Field>
          </div>
        ) : (
          <div className="form-grid">
            {!isEdit ? (
              <Field label="编码" required hint="唯一，保存时转为大写">
                <TextInput
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder={entity === 'customers' ? '例如 CUS-003' : entity === 'suppliers' ? '例如 SUP-003' : '例如 PART-004'}
                />
              </Field>
            ) : null}
            <Field
              label={entity === 'customers' ? '客户名称' : entity === 'suppliers' ? '供应商名称' : '配件名称'}
              required
            >
              <TextInput value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            {entity === 'parts' ? (
              <>
                <Field label="规格">
                  <TextInput value={spec} onChange={(event) => setSpec(event.target.value)} />
                </Field>
                <Field label="单位">
                  <TextInput value={unit} onChange={(event) => setUnit(event.target.value)} />
                </Field>
              </>
            ) : (
              <>
                <Field label="联系方式">
                  <TextInput value={contact} onChange={(event) => setContact(event.target.value)} placeholder="合成联系人 / 合成电话" />
                </Field>
                {entity === 'customers' ? (
                  <>
                    <Field label="税号（选填）" hint="可以不填；仅用于展示与人工对账">
                      <TextInput value={taxNo} onChange={(event) => setTaxNo(event.target.value)} maxLength={50} placeholder="例如 91310000DEMO0001X" />
                    </Field>
                    <Field label="地址（选填）" hint="可以不填">
                      <TextInput value={address} onChange={(event) => setAddress(event.target.value)} maxLength={200} placeholder="例如 上海市合成路 1 号" />
                    </Field>
                  </>
                ) : null}
              </>
            )}
          </div>
        )}
        <p className="muted-note">提示：历史订单保存客户名、产品名与价格快照，修改基础数据不会改写历史单据。</p>
      </div>
    </Modal>
  );
}

function UserEditModal({
  user,
  departments,
  onClose,
  onDone
}: {
  user: UserRow;
  departments: DepartmentRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [displayName, setDisplayName] = useState(user.displayName);
  const [role, setRole] = useState(user.role);
  const [departmentId, setDepartmentId] = useState(user.departmentId ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deviceControl, setDeviceControl] = useState(Boolean(user.deviceControlEnabled));
  const [devices, setDevices] = useState<
    Array<{ id: string; deviceId: string; label: string; status: string; lastSeenAt: string }>
  >([]);
  const [newDeviceId, setNewDeviceId] = useState('');
  const [newDeviceLabel, setNewDeviceLabel] = useState('');
  const [deviceBusy, setDeviceBusy] = useState(false);
  const category = role === 'ADMIN' ? null : role;
  const options = departments.filter((department) => department.active && department.category === category);

  const loadDevices = () => {
    api
      .get<{ deviceControlEnabled: boolean; items: typeof devices }>(`/users/${user.id}/devices`)
      .then((data) => {
        setDeviceControl(data.deviceControlEnabled);
        setDevices(data.items);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    loadDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  const toggleDeviceControl = async () => {
    const next = !deviceControl;
    setDeviceBusy(true);
    setError(null);
    try {
      await api.patch(`/users/${user.id}`, { deviceControlEnabled: next });
      setDeviceControl(next);
      toast.success(
        next ? '已启用受控设备' : '已关闭受控设备',
        next ? '该账号只允许在已登记设备登录，旧会话已失效' : '该账号恢复为任意设备可登录'
      );
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setDeviceBusy(false);
    }
  };

  const registerDevice = async () => {
    if (newDeviceId.trim().length < 8) return setError('设备标识至少 8 位，可从登录页报错信息中复制');
    setDeviceBusy(true);
    setError(null);
    try {
      await api.post(`/users/${user.id}/devices`, {
        deviceId: newDeviceId.trim(),
        label: newDeviceLabel.trim()
      });
      setNewDeviceId('');
      setNewDeviceLabel('');
      toast.success('设备已登记', '该设备现在可以登录此账号');
      loadDevices();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setDeviceBusy(false);
    }
  };

  const revokeDevice = async (deviceId: string) => {
    setDeviceBusy(true);
    setError(null);
    try {
      await api.delete(`/users/${user.id}/devices/${encodeURIComponent(deviceId)}`);
      toast.success('设备已撤销', '该设备上的登录会话已同时失效');
      loadDevices();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setDeviceBusy(false);
    }
  };

  const save = async () => {
    setError(null);
    if (!displayName.trim()) return setError('请填写姓名');
    if (role !== 'ADMIN' && !departmentId) return setError('现场角色必须绑定所属部门');
    setSaving(true);
    try {
      await api.patch('/users/' + user.id, {
        displayName: displayName.trim(),
        role,
        departmentId: role === 'ADMIN' ? null : departmentId || null
      });
      toast.success(
        '员工已更新',
        role === user.role ? `${user.displayName} 的资料已保存` : `${user.displayName} 已变更为 ${ROLE_LABELS[role] ?? role}，旧会话已失效`
      );
      onDone();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={'编辑员工 · ' + user.username}
      subtitle="绑定部门后，该员工只能看到并处理本部门的生产/现场任务。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button loading={saving} onClick={() => void save()}>
            保存
          </Button>
        </>
      }
    >
      <div className="stack">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field label="姓名" required>
          <TextInput value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={40} />
        </Field>
        <Field
          label="角色"
          required
          hint="变更为现场角色需同时选择对应类别的部门；角色变更会立即撤销该账号的所有旧会话。"
        >
          <Select
            value={role}
            onChange={(event) => {
              const nextRole = event.target.value as UserRow['role'];
              setRole(nextRole);
              // 角色变化后原部门类别可能不匹配，自动清空，交给用户重选
              if (nextRole === 'ADMIN' || departmentId) {
                const current = departments.find((department) => department.id === departmentId);
                if (!current || current.category !== nextRole) setDepartmentId('');
              }
            }}
          >
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        {role === 'ADMIN' ? (
          <p className="muted-note">管理员不绑定现场部门。</p>
        ) : (
          <Field
            label="所属部门"
            required
            hint={'请选择类别为「' + (CATEGORY_LABELS[role] ?? role) + '」的部门；修改后现场任务可见范围立即变化。'}
          >
            <Select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)}>
              <option value="">请选择部门</option>
              {options.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <p className="muted-note">
          已下发给旧部门的任务不会自动转移：请让原部门处理，或用管理员账号在订单详情中代报生产反馈。
        </p>

        <div className="device-control">
          <div className="device-control-head">
            <div>
              <strong>受控设备</strong>
              <small>开启后，该账号只能在已登记设备上登录；开启/关闭会立即撤销旧会话。</small>
            </div>
            <Button
              size="sm"
              variant={deviceControl ? 'secondary' : 'ghost'}
              loading={deviceBusy}
              onClick={() => void toggleDeviceControl()}
            >
              {deviceControl ? '关闭受控' : '启用受控'}
            </Button>
          </div>
          {deviceControl ? (
            <>
              {devices.length ? (
                <ul className="device-list">
                  {devices.map((device) => (
                    <li key={device.id}>
                      <code title={device.deviceId}>{device.deviceId.slice(0, 12)}…</code>
                      <span>{device.label || '未命名设备'}</span>
                      <span className={device.status === 'ACTIVE' ? 'device-state is-active' : 'device-state'}>
                        {device.status === 'ACTIVE' ? '使用中' : '已撤销'}
                      </span>
                      {device.status === 'ACTIVE' ? (
                        <button
                          type="button"
                          className="device-revoke"
                          onClick={() => void revokeDevice(device.deviceId)}
                        >
                          撤销
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted-note">尚未登记设备。用户登录失败时会显示设备标识，复制到下方即可登记。</p>
              )}
              <div className="device-add">
                <TextInput
                  value={newDeviceId}
                  onChange={(event) => setNewDeviceId(event.target.value)}
                  placeholder="设备标识（登录报错中可复制）"
                  maxLength={128}
                />
                <TextInput
                  value={newDeviceLabel}
                  onChange={(event) => setNewDeviceLabel(event.target.value)}
                  placeholder="设备名称，如：车间一号平板"
                  maxLength={40}
                />
                <Button size="sm" loading={deviceBusy} onClick={() => void registerDevice()}>
                  登记
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

function PartSuppliersModal({
  part,
  suppliers,
  onClose,
  onDone
}: {
  part: PartRow;
  suppliers: CustomerRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const rows = useAsync<{
    items: Array<{
      supplierId: string;
      supplierName: string;
      supplierActive: boolean;
      unitPriceCents: number;
      unitPrice: string;
      leadDays: number;
      isDefault: boolean;
      note: string;
    }>;
  }>(() => api.get(`/parts/${part.id}/suppliers`), [part.id]);
  const [supplierId, setSupplierId] = useState('');
  const [unitPrice, setUnitPrice] = useState('0.00');
  const [leadDays, setLeadDays] = useState('0');
  const [isDefault, setIsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    if (!supplierId) return setError('请选择供应商');
    if (!/^\d+(\.\d{1,2})?$/.test(unitPrice)) return setError('参考单价格式不合法');
    setBusy(true);
    try {
      await api.put(`/parts/${part.id}/suppliers/${supplierId}`, {
        unitPrice,
        leadDays: Number(leadDays) || 0,
        isDefault,
        note: ''
      });
      toast.success('供应关系已保存', isDefault ? '已设为默认供应商' : undefined);
      rows.reload();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (targetId: string) => {
    if (!window.confirm('删除该供应关系？不会影响历史采购单。')) return;
    try {
      await api.delete(`/parts/${part.id}/suppliers/${targetId}`);
      toast.success('已删除供应关系');
      rows.reload();
    } catch (reason) {
      toast.error('删除失败', errorMessage(reason));
    }
  };

  const items = rows.data?.items ?? [];
  const available = suppliers.filter(
    (supplier) => supplier.active && !items.some((item) => item.supplierId === supplier.id)
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={`供应关系 · ${part.name}`}
      subtitle="维护可采购的供应商、参考单价与交期；默认供应商会在建采购单时自动带出。"
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            关闭
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            保存供应关系
          </Button>
        </>
      }
    >
      <div className="stack">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {items.length === 0 ? (
          <p className="muted-note">尚未维护供应商。选择一个供应商并填写参考价后保存。</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>供应商</th>
                  <th>参考单价</th>
                  <th>交期</th>
                  <th>默认</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.supplierId}>
                    <td>
                      <strong>{item.supplierName}</strong>
                      {item.supplierActive ? null : <span className="soft-badge soft-badge-off">停用</span>}
                    </td>
                    <td className="num">{item.unitPrice}</td>
                    <td className="num">{item.leadDays} 天</td>
                    <td>{item.isDefault ? <span className="soft-badge soft-badge-ok">默认</span> : '—'}</td>
                    <td>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="删除供应关系"
                        onClick={() => void remove(item.supplierId)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="form-grid two">
          <Field label="供应商" required hint={available.length === 0 ? '全部供应商都已维护，可直接修改下方数值' : undefined}>
            <Select
              value={supplierId}
              onChange={(event) => {
                const next = event.target.value;
                setSupplierId(next);
                const existing = items.find((item) => item.supplierId === next);
                if (existing) {
                  setUnitPrice(existing.unitPrice);
                  setLeadDays(String(existing.leadDays));
                  setIsDefault(existing.isDefault);
                }
              }}
            >
              <option value="">请选择供应商</option>
              {available.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
              {items.map((item) => (
                <option key={item.supplierId} value={item.supplierId}>
                  {item.supplierName}（已维护）
                </option>
              ))}
            </Select>
          </Field>
          <Field label="参考单价" required>
            <TextInput value={unitPrice} onChange={(event) => setUnitPrice(event.target.value)} />
          </Field>
          <Field label="交期（天）">
            <TextInput type="number" min={0} value={leadDays} onChange={(event) => setLeadDays(event.target.value)} />
          </Field>
          <Field label="设为默认供应商">
            <label className="checkbox-row">
              <input type="checkbox" checked={isDefault} onChange={(event) => setIsDefault(event.target.checked)} />
              <span>建采购单时自动选中</span>
            </label>
          </Field>
        </div>
        <p className="muted-note">
          保存后，订单详情建采购单时选择该配件会自动带出默认供应商与参考单价，仍可手动改选。
        </p>
      </div>
    </Modal>
  );
}

function ResetPasswordModal({
  user,
  onClose,
  onDone
}: {
  user: UserRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setError(null);
    if (password.length < 8) return setError('新密码至少 8 位');
    if (password !== confirm) return setError('两次输入的密码不一致');
    setSubmitting(true);
    try {
      await api.patch(`/users/${user.id}`, { password });
      toast.success('密码已重置', `${user.displayName} 的旧会话已退出，请通过受控渠道告知新密码`);
      onDone();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`重置密码 · ${user.displayName}`}
      subtitle={`账号 ${user.username}；系统只保存密码哈希，管理员无法查看原密码`}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button loading={submitting} onClick={() => void submit()}>
            确认重置
          </Button>
        </>
      }
    >
      <div className="stack">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Alert tone="warning" title="重置后立即生效">
          该员工的所有登录会话会被撤销，需要用新密码重新登录。请通过受控渠道告知本人，不要写入订单备注或浏览器存储。
        </Alert>
        <Field label="新密码" required hint="至少 8 位">
          <TextInput
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            autoFocus
          />
        </Field>
        <Field label="确认新密码" required>
          <TextInput
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            autoComplete="new-password"
          />
        </Field>
      </div>
    </Modal>
  );
}
