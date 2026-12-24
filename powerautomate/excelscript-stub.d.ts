// Minimal type stub of the Office Scripts API surface used by MyFOC, so the generated script can be
// type-checked locally (strict, no implicit any) before pasting it into Excel.
declare namespace ExcelScript {
  interface Workbook {
    getTable(name: string): Table | undefined;
  }
  interface Table {
    getName(): string;
    getRowCount(): number;
    getHeaderRowRange(): Range;
    getRangeBetweenHeaderAndTotal(): Range;
    addRows(index?: number, values?: (string | number | boolean)[][]): void;
    deleteRowsAt(index: number, count?: number): void;
  }
  interface Range {
    getValues(): (string | number | boolean)[][];
    setValues(values: (string | number | boolean)[][]): void;
    getRow(row: number): Range;
  }
}
