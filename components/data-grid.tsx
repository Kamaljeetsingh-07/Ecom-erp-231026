'use client';

import React, { useMemo, useState } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
  type ColumnFiltersState,
  type RowSelectionState,
} from '@tanstack/react-table';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  Download,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  X,
  Pencil,
  Check,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';

export type GridColumn<T> = {
  id: string;
  header: string;
  accessorKey?: keyof T | string;
  accessorFn?: (row: T) => any;
  cell?: (row: T) => React.ReactNode;
  exportValue?: (row: T) => string | number | null | undefined;
  editable?: boolean;
  editor?: (row: T, value: string, onSave: (val: string) => void, onCancel: () => void) => React.ReactNode; 
  size?: number;
  enableColumnFilter?: boolean;
  filterVariant?: 'text' | 'number';
  filterFn?: (row: T, filterValue: any) => boolean;
  frozen?: boolean;
};

type DataGridProps<T> = {
  data: T[];
  columns: GridColumn<T>[];
  getRowId: (row: T) => string;
  globalFilter: string;
  onGlobalFilterChange: (v: string) => void;
  onCellEdit?: (rowId: string, columnId: string, value: string) => void;
  pageSize?: number;
  pageSizeOptions?: number[];
  onPageSizeChange?: (size: number) => void;
  emptyMessage?: string;
  toolbarActions?: React.ReactNode;
  rowActions?: (row: T) => React.ReactNode;
  onRowClick?: (row: T) => void;
  customExport?: (rows: T[]) => string;
  exportFilename?: string;
  enableRowSelection?: boolean;
  onSelectionChange?: (rows: T[]) => void;
};

export function DataGrid<T>({
  data,
  columns,
  getRowId,
  globalFilter,
  onGlobalFilterChange,
  onCellEdit,
  pageSize = 25,
  pageSizeOptions = [10, 25, 50, 100, 10000],
  onPageSizeChange,
  emptyMessage = 'No records found.',
  toolbarActions,
  rowActions,
  onRowClick,
  customExport,
  exportFilename = 'export.csv',
  enableRowSelection = true,
  onSelectionChange,
}: DataGridProps<T>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>({});
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [editing, setEditing] = useState<{ rowId: string; columnId: string } | null>(null);
  const [editValue, setEditValue] = useState('');

  const tableColumns = useMemo<ColumnDef<T, unknown>[]>(() => {
    const cols: ColumnDef<T, unknown>[] = columns.map((col) => {
      const cellRender = (info: any) => {
        const row = info.row.original as T;
        const isEditing = editing?.rowId === getRowId(row) && editing?.columnId === col.id;
        
        if (isEditing && col.editor) {
          return col.editor(
            row, 
            editValue, 
            (val: string) => {
              onCellEdit?.(getRowId(row), col.id, val);
              setEditing(null);
            },
            () => {
              setEditing(null);
            }
          );
        }
        if (col.cell) return col.cell(row);
        if (col.accessorKey) {
          const val = (row as Record<string, unknown>)[col.accessorKey as string];
          return val != null ? <span className="block truncate" style={{ maxWidth: Math.max(40, (col.size ?? 150) - 24) }} title={String(val)}>{String(val)}</span> : '';
        }
        return null;
      };

      const baseDef: any = {
        id: col.id,
        size: col.size ?? 150,
        enableHiding: true,
        enableColumnFilter: col.enableColumnFilter ?? true,
        header: () => <span>{col.header}</span>,
        cell: cellRender,
      };

      if (col.accessorFn) {
        baseDef.accessorFn = col.accessorFn; // <-- YEH ADD KAREIN
      } else if (col.accessorKey) {
        baseDef.accessorKey = col.accessorKey as string;
      } else {
        baseDef.accessorFn = (row: T) => getRowId(row);
      }


      // ✅ Updated Filter Logic
      if (col.filterFn) {
        baseDef.filterFn = (row: any, _id: string, filterValue: any) =>
          col.filterFn!(row.original as T, filterValue);
      } else {
        baseDef.filterFn = (row: any, columnId: string, filterValue: any) => {
          if (typeof filterValue === 'string') {
            const val = row.getValue(columnId);
            return String(val ?? '').toLowerCase().includes(filterValue.toLowerCase());
          }

          const operator = filterValue?.operator ?? 'contains';
          const value = filterValue?.value ?? '';
          
          const cellValue = row.getValue(columnId);
          const cellString = cellValue == null ? '' : String(cellValue).trim();

          if (operator === 'empty') return cellString === '';
          if (operator === 'notEmpty') return cellString !== '';
          if (operator === 'contains' && value) {
            if (col.filterVariant === 'number') return Number(cellValue) === Number(value);
            return cellString.toLowerCase().includes(value.toLowerCase());
          }
          if (col.filterVariant === 'number' && value !== '') {
            const cellNumber = Number(cellValue);
            const filterNumber = Number(value);
            if (!Number.isFinite(cellNumber) || !Number.isFinite(filterNumber)) return false;
            if (operator === 'gt') return cellNumber > filterNumber;
            if (operator === 'gte') return cellNumber >= filterNumber;
            if (operator === 'lt') return cellNumber < filterNumber;
            if (operator === 'lte') return cellNumber <= filterNumber;
          }
          
          return true;
        };
      }

      return baseDef as ColumnDef<T, unknown>;
    });

    if (enableRowSelection) {
      cols.unshift({
        id: '_select',
        size: 50,
        enableHiding: false,
        enableSorting: false,
        enableColumnFilter: false,
        frozen: true,
        header: ({ table }) => (
          <div className="px-1">
            <Checkbox
              checked={table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && "indeterminate")}
              onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
              aria-label="Select all"
            />
          </div>
        ),
        cell: ({ row }) => (
          <div className="px-1" onClick={(e) => e.stopPropagation()}>
            <Checkbox
              checked={row.getIsSelected()}
              onCheckedChange={(value) => row.toggleSelected(!!value)}
              aria-label="Select row"
            />
          </div>
        ),
      } as ColumnDef<T, unknown>);
    }

    if (rowActions) {
      cols.push({
        id: '_actions',
        size: 60,
        enableHiding: false,
        enableColumnFilter: false,
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: (info: any) => rowActions(info.row.original as T),
      } as ColumnDef<T, unknown>);
    }

    return cols;
  }, [columns, editing, editValue, getRowId, onCellEdit, rowActions, enableRowSelection]);

  const table = useReactTable({
    data,
    columns: tableColumns,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      globalFilter,
      rowSelection,
    },
    getRowId,
    enableRowSelection,
    onRowSelectionChange: setRowSelection,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onGlobalFilterChange,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
    globalFilterFn: (row, _columnId, filterValue) => {
      const val = String(filterValue).toLowerCase();
      const obj = row.original as Record<string, unknown>;
      return Object.values(obj).some((v) => v != null && String(v).toLowerCase().includes(val));
    },
  });

  const frozenOffset = (id: string) => {
    let offset = 0;
    for (const column of table.getVisibleLeafColumns()) {
      if (column.id === id) break;
      if (column.id === '_select' || columns.find((item) => item.id === column.id)?.frozen) offset += column.getSize();
    }
    return offset;
  };

  const exportCSV = () => {
    const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original as T);
    const sortedRows = table.getSortedRowModel().rows.map((r) => r.original as T);
    
    const dataToExport = selectedRows.length > 0 ? selectedRows : sortedRows;

    let csv: string;
    if (customExport) {
      csv = customExport(dataToExport);
    } else {
      const visibleCols = columns.filter((c) => columnVisibility[c.id] !== false);
      const header = visibleCols.map((c) => `"${c.header}"`).join(',');
      const rows = dataToExport.map((row) => {
        const obj = row as Record<string, unknown>;
        return visibleCols
          .map((c) => {
            let v: unknown;
            if (c.exportValue) {
              v = c.exportValue(row);
            } else if (c.accessorKey) {
              v = obj[c.accessorKey as string];
            } else {
              v = '';
            }
            return `"${String(v ?? '').replace(/"/g, '""')}"`;
          })
          .join(',');
      });
      csv = [header, ...rows].join('\n');
    }

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFilename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const currentPageSize = table.getState().pagination.pageSize;
  const selectedCount = table.getSelectedRowModel().rows.length;
  React.useEffect(() => {
    onSelectionChange?.(table.getSelectedRowModel().rows.map((row) => row.original));
  }, [rowSelection, data, onSelectionChange]);
  const hasFilters = !!globalFilter || columnFilters.length > 0;
  const clearFilters = () => { onGlobalFilterChange(''); setColumnFilters([]); table.setPageIndex(0); };
  const startEdit = (rowId: string, columnId: string, currentValue: string) => {
    setEditValue(currentValue);
    setEditing({ rowId, columnId });
  };

  return (
    <div className="erp-data-grid flex min-w-0 flex-col space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-xs">
        <div className="flex items-center gap-2"><span className="font-semibold text-foreground">Records</span><span className="rounded bg-muted px-1.5 py-0.5 font-mono text-muted-foreground">{table.getFilteredRowModel().rows.length.toLocaleString()}</span>{(globalFilter || columnFilters.length > 0) && <span className="text-muted-foreground">of {data.length.toLocaleString()}</span>}</div>
        {selectedCount > 0 && <Button variant="ghost" size="sm" className="h-6 text-xs text-primary" onClick={() => setRowSelection({})}>{selectedCount} selected <X className="ml-2 h-3 w-3" /><span className="sr-only">Clear selection</span></Button>}
      </div>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-0 basis-full sm:flex-1 sm:basis-auto sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={globalFilter}
            onChange={(e) => onGlobalFilterChange(e.target.value)}
            aria-label="Search table"
            placeholder="Search records…"
            className="pl-9 pr-9"
          />
          {globalFilter && (
            <button
              aria-label="Clear search" onClick={() => onGlobalFilterChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbarActions}
          {(sorting.length > 0 || hasFilters) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setSorting([]); clearFilters(); }}
            >
              <X className="mr-2 h-4 w-4" />
              Reset search & filters
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Eye className="mr-2 h-4 w-4" />
                Columns
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[60vh] w-56 overflow-y-auto">
              <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
              <DropdownMenuItem onSelect={(event) => { event.preventDefault(); setColumnVisibility({}); }}>Show all columns</DropdownMenuItem>
              <DropdownMenuSeparator />
              {table.getAllLeafColumns()
                .filter((c) => c.id !== '_actions' && c.id !== '_select' && c.getCanHide())
                .map((col) => (
                  <DropdownMenuCheckboxItem
                    key={col.id}
                    checked={col.getIsVisible()}
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(checked) => col.toggleVisibility(checked)}
                  >
                    {columns.find((c) => c.id === col.id)?.header ?? col.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" onClick={exportCSV} disabled={selectedCount === 0 && table.getFilteredRowModel().rows.length === 0}>
            <Download className="mr-2 h-4 w-4" />
            {selectedCount > 0 ? `Export selected (${selectedCount})` : hasFilters ? 'Export results' : 'Export all'}
          </Button>
          
          {pageSizeOptions.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  {currentPageSize === 10000 ? 'All' : currentPageSize} rows
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Rows per page: {currentPageSize === 10000 ? 'All' : currentPageSize}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {pageSizeOptions.map((opt) => (
                  <DropdownMenuItem
                    key={opt}
                    onClick={() => {
                      table.setPageSize(opt);
                      onPageSizeChange?.(opt);
                    }}
                  >
                    {opt === currentPageSize ? (
                      <Check className="mr-2 h-3.5 w-3.5" />
                    ) : (
                      <span className="mr-2 w-3.5" />
                    )}
                    {opt === 10000 ? 'All' : opt}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {columnFilters.length > 0 && <div className="flex flex-wrap gap-1.5" aria-label="Active column filters">
        {columnFilters.map((filter) => <button key={filter.id} type="button" onClick={() => table.getColumn(filter.id)?.setFilterValue(undefined)} className="inline-flex items-center gap-1.5 rounded border border-primary/20 bg-primary/5 px-2 py-1 text-xs text-primary" aria-label={`Remove ${columns.find((column) => column.id === filter.id)?.header || filter.id} filter`}>
          {columns.find((column) => column.id === filter.id)?.header || filter.id}: {describeFilter(filter.value)}<X className="h-3 w-3 shrink-0" />
        </button>)}
      </div>}

      {/* Grid */}
      <div className="erp-grid-scroll overflow-auto rounded-md border scrollbar-thin" tabIndex={0} role="region" aria-label="Scrollable data table">
        <table className="erp-table w-full border-separate border-spacing-0 text-[13px]">
          <thead className="sticky top-0 z-20 bg-muted">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((header) => {
                  const isSelectCol = header.column.id === '_select';
                  const col = columns.find((c) => c.id === header.column.id);
                  const frozen = col?.frozen || isSelectCol;
                  const sortDir = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      style={{ width: header.getSize(), minWidth: header.getSize(), left: frozen ? frozenOffset(header.column.id) : undefined }}
                      aria-sort={sortDir === 'asc' ? 'ascending' : sortDir === 'desc' ? 'descending' : undefined}
                      tabIndex={header.column.getCanSort() ? 0 : undefined}
                      onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); header.column.getToggleSortingHandler()?.(event); } }}
                      className={cn(
                        'border-b px-3 py-2 text-left font-semibold text-foreground/80 whitespace-nowrap',
                        frozen && 'erp-frozen sticky z-10',
                        header.column.getCanSort() && 'cursor-pointer select-none hover:bg-muted'
                      )}
                      onClick={header.column.getCanSort() ? header.column.getToggleSortingHandler() : undefined}
                    >
                      <div className="flex items-center gap-1.5">
                        <span>{flexRender(header.column.columnDef.header, header.getContext())}</span>
                        {header.column.getCanSort() && (
                          <span className="text-muted-foreground">
                            {sortDir === 'asc' ? (
                              <ArrowUp className="h-3 w-3" />
                            ) : sortDir === 'desc' ? (
                              <ArrowDown className="h-3 w-3" />
                            ) : (
                              <ArrowUpDown className="h-3 w-3 opacity-40" />
                            )}
                          </span>
                        )}
                        {header.column.getCanFilter() && (
                          <ColumnFilter
                            column={header.column}
                            columnId={header.column.id}
                            variant={col?.filterVariant}
                          />
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={tableColumns.length} className="px-3 py-12 text-center text-muted-foreground">
                  <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                    <Search className="mb-1 h-7 w-7 text-muted-foreground/60" aria-hidden="true" />
                    <p className="font-medium text-foreground">{hasFilters ? 'No matching records' : emptyMessage}</p>
                    {hasFilters && <><p className="text-xs">Try a different search or clear the filters to see more records.</p><Button size="sm" variant="outline" onClick={clearFilters}>Clear search & filters</Button></>}
                  </div>
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => {
                const obj = row.original as Record<string, unknown>;
                const isSelected = row.getIsSelected();
                return (
                  <tr
                    key={row.id}
                    data-selected={isSelected}
                    tabIndex={onRowClick ? 0 : undefined}
                    onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) onRowClick?.(row.original as T); }}
                    className={cn(
                      'border-b transition-colors hover:bg-muted/40',
                      isSelected && 'bg-primary/10 hover:bg-primary/15',
                      onRowClick && 'cursor-pointer'
                    )}
                    onClick={() => {
                       onRowClick?.(row.original as T)
                    }}
                  >
                    {row.getVisibleCells().map((cell) => {
                      const isSelectCol = cell.column.id === '_select';
                      const col = columns.find((c) => c.id === cell.column.id);
                      const frozen = col?.frozen || isSelectCol;
                      const isEditing = editing?.rowId === row.id && editing?.columnId === cell.column.id;
                      return (
                        <td
                          key={cell.id}
                          style={{ width: cell.column.getSize(), minWidth: cell.column.getSize(), left: frozen ? frozenOffset(cell.column.id) : undefined }}
                          className={cn(
                            'px-3 py-2 align-top',
                            frozen && 'erp-frozen sticky z-[1]',
                            isSelected && frozen && 'bg-primary/10',
                            isEditing && 'p-0.5'
                          )}
                        >
                          {col?.editable && !isEditing && onCellEdit ? (
                            <div
                              className="group relative cursor-text rounded px-1 py-0.5 hover:bg-primary/5"
                              onClick={(e) => {
                                e.stopPropagation();
                                const val = col.accessorKey
                                  ? String(obj[col.accessorKey as string] ?? '')
                                  : '';
                                startEdit(row.id, cell.column.id, val);
                              }}
                            >
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                              <Pencil className="absolute right-1 top-1 h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-60" />
                            </div>
                          ) : (
                            flexRender(cell.column.columnDef.cell, cell.getContext())
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {table.getFilteredRowModel().rows.length ? table.getState().pagination.pageIndex * table.getState().pagination.pageSize + 1 : 0}–{Math.min((table.getState().pagination.pageIndex + 1) * table.getState().pagination.pageSize, table.getFilteredRowModel().rows.length)} of {table.getFilteredRowModel().rows.length.toLocaleString()} records
        </p>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="First page" onClick={() => table.setPageIndex(0)} disabled={!table.getCanPreviousPage()}>
            <ChevronsLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="icon" aria-label="Previous page" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="px-2 text-sm text-muted-foreground">
            Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount() || 1}
          </span>
          <Button variant="outline" size="icon" aria-label="Next page" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="icon" aria-label="Last page" onClick={() => table.setPageIndex(table.getPageCount() - 1)} disabled={!table.getCanNextPage()}>
            <ChevronsRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

// ✅ Updated ColumnFilter Component
function describeFilter(value: unknown): string {
  if (typeof value === 'string') return value;
  const filter = value as { operator?: string; value?: unknown } | null;
  const operators: Record<string, string> = { contains: 'matches', empty: 'is blank', notEmpty: 'is filled', gt: '>', gte: '≥', lt: '<', lte: '≤' };
  return [operators[filter?.operator || 'contains'] || 'matches', String(filter?.value ?? '')].filter(Boolean).join(' ');
}

function ColumnFilter({
  column,
  columnId,
  variant = 'text',
}: {
  column: any;
  columnId: string;
  variant?: 'text' | 'number';
}) {
  const [open, setOpen] = useState(false);
  const filterValue = column.getFilterValue() || { operator: 'contains', value: '' };
  const { operator, value } = filterValue;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          aria-label={`Filter ${columnId}`}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            'rounded p-0.5 hover:bg-accent',
            (value || operator === 'empty' || operator === 'notEmpty') && 'text-primary'
          )}
        >
          <Search className="h-3 w-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-56 p-3 flex flex-col gap-2"
        onClick={(e) => e.stopPropagation()}
        align="start"
      >
        {/* Dropdown to select condition */}
        <select
          aria-label={`Filter condition for ${columnId}`}
          value={operator}
          onChange={(e) => column.setFilterValue({ ...filterValue, operator: e.target.value, value: '' })}
          className="h-8 w-full rounded border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        >
          <option value="contains">{variant === 'number' ? 'Equals...' : 'Contains text...'}</option>
          {variant === 'number' && <option value="gt">Greater than...</option>}
          {variant === 'number' && <option value="gte">Greater than or equal...</option>}
          {variant === 'number' && <option value="lt">Less than...</option>}
          {variant === 'number' && <option value="lte">Less than or equal...</option>}
          <option value="empty">Is Blank (Empty)</option>
          <option value="notEmpty">Is Filled (Not Empty)</option>
        </select>

        {/* Input field only visible for 'contains' */}
        {!['empty', 'notEmpty'].includes(operator) && (
          <Input
            type={variant === 'number' ? 'number' : 'text'}
            autoFocus
            aria-label={`Filter value for ${columnId}`}
            value={value}
            onChange={(e) => column.setFilterValue({ ...filterValue, value: e.target.value })}
            placeholder={`Filter ${columnId}…`}
            className="h-8 text-xs"
          />
        )}

        {(value || operator === 'empty' || operator === 'notEmpty') && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-1 h-7 w-full text-xs"
            onClick={() => column.setFilterValue(undefined)}
          >
            Clear filter
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

// Reusable inline text editor for editable grid cells
export function TextCellEditor({
  value,
  onSave,
  onCancel,
}: {
  value: string;
  onSave: (val: string) => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState(value);
  return (
    <div className="flex items-center gap-1">
      <Input
        autoFocus
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.stopPropagation();
            onSave(v);
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
          }
        }}
        className="h-7 text-sm"
      />
      <Button 
        aria-label="Save cell"
        size="icon" 
        variant="ghost" 
        className="h-7 w-7" 
        onClick={(e) => { e.stopPropagation(); onSave(v); }}
      >
        <Check className="h-3.5 w-3.5 text-success" />
      </Button>
      <Button 
        aria-label="Cancel editing"
        size="icon" 
        variant="ghost" 
        className="h-7 w-7" 
        onClick={(e) => { e.stopPropagation(); onCancel(); }}
      >
        <X className="h-3.5 w-3.5 text-muted-foreground" />
      </Button>
    </div>
  );
}
