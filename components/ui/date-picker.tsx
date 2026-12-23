'use client';

import * as React from 'react';
import { format, setMonth, setYear } from 'date-fns';
import { es } from 'date-fns/locale';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface DatePickerProps {
  value?: Date | null;
  onChange: (date: Date | undefined) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  fromYear?: number;
  toYear?: number;
  minDate?: Date | null;
  maxDate?: Date | null;
  /** Mostrar "Limpiar" (en campos obligatorios conviene ocultarlo) */
  clearable?: boolean;
  id?: string;
  'aria-label'?: string;
  /** Formato corto en el boton ("9 ene 2027"), para espacios angostos */
  compact?: boolean;
}

function stripTime(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

const MONTHS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

const DAYS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

export function DatePicker({
  value,
  onChange,
  placeholder = 'Selecciona una fecha',
  disabled = false,
  className,
  fromYear = 2020,
  toYear = new Date().getFullYear() + 3,
  minDate,
  maxDate,
  clearable = true,
  id,
  'aria-label': ariaLabel,
  compact = false,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const [viewDate, setViewDate] = React.useState<Date>(value || new Date());
  // Al abrir, el calendario muestra el mes de la fecha elegida (o del minimo permitido)
  React.useEffect(() => {
    if (open) setViewDate(value || (minDate && minDate.getTime() > Date.now() ? minDate : new Date()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Generate years array
  const years = React.useMemo(() => {
    const arr = [];
    const top = Math.max(toYear, value?.getFullYear() ?? 0, minDate?.getFullYear() ?? 0);
    const bottom = Math.min(fromYear, value?.getFullYear() ?? fromYear);
    for (let y = top; y >= bottom; y--) {
      arr.push(y);
    }
    return arr;
  }, [fromYear, toYear, value, minDate]);

  // Get calendar days for current month view
  const calendarDays = React.useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    
    // Adjust for Monday start (0 = Monday, 6 = Sunday)
    let startDay = firstDay.getDay() - 1;
    if (startDay < 0) startDay = 6;
    
    const days: { date: Date; isCurrentMonth: boolean }[] = [];
    
    // Previous month days
    for (let i = startDay - 1; i >= 0; i--) {
      days.push({
        date: new Date(year, month, -i),
        isCurrentMonth: false,
      });
    }
    
    // Current month days
    for (let d = 1; d <= lastDay.getDate(); d++) {
      days.push({
        date: new Date(year, month, d),
        isCurrentMonth: true,
      });
    }
    
    // Next month days to complete grid
    const remaining = 42 - days.length;
    for (let d = 1; d <= remaining; d++) {
      days.push({
        date: new Date(year, month + 1, d),
        isCurrentMonth: false,
      });
    }
    
    return days;
  }, [viewDate]);

  const handleMonthChange = (monthStr: string) => {
    setViewDate(setMonth(viewDate, parseInt(monthStr)));
  };

  const handleYearChange = (yearStr: string) => {
    setViewDate(setYear(viewDate, parseInt(yearStr)));
  };

  const handlePrevMonth = () => {
    setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1));
  };

  const isDisabledDate = (date: Date) => {
    const time = stripTime(date);
    if (minDate && time < stripTime(minDate)) return true;
    if (maxDate && time > stripTime(maxDate)) return true;
    return false;
  };

  const handleSelectDate = (date: Date) => {
    if (isDisabledDate(date)) return;
    onChange(date);
    setOpen(false);
  };

  const isSelected = (date: Date) => {
    if (!value) return false;
    return (
      date.getDate() === value.getDate() &&
      date.getMonth() === value.getMonth() &&
      date.getFullYear() === value.getFullYear()
    );
  };

  const isToday = (date: Date) => {
    const today = new Date();
    return (
      date.getDate() === today.getDate() &&
      date.getMonth() === today.getMonth() &&
      date.getFullYear() === today.getFullYear()
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          aria-label={ariaLabel}
          variant="outline"
          disabled={disabled}
          className={cn(
            'h-11 w-full justify-start rounded-lg border-transparent bg-muted px-4 text-left font-normal hover:bg-muted/70',
            !value && 'text-muted-foreground',
            className
          )}
        >
          <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
          {value ? (
            <span className="truncate">{format(value, compact ? 'd MMM yyyy' : "d 'de' MMMM 'de' yyyy", { locale: es })}</span>
          ) : (
            <span className="truncate">{placeholder}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <div className="p-3">
          {/* Month/Year Selectors */}
          <div className="flex items-center justify-between gap-2 mb-3">
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={handlePrevMonth}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            
            <div className="flex gap-2 flex-1">
              <Select
                value={viewDate.getMonth().toString()}
                onValueChange={handleMonthChange}
              >
                <SelectTrigger className="h-8 flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONTHS.map((month, index) => (
                    <SelectItem key={month} value={index.toString()}>
                      {month}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              
              <Select
                value={viewDate.getFullYear().toString()}
                onValueChange={handleYearChange}
              >
                <SelectTrigger className="h-8 w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {years.map((year) => (
                    <SelectItem key={year} value={year.toString()}>
                      {year}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={handleNextMonth}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          
          {/* Calendar Grid */}
          <div className="grid grid-cols-7 gap-1">
            {/* Day headers */}
            {DAYS.map((day) => (
              <div
                key={day}
                className="h-8 w-8 flex items-center justify-center text-xs font-medium text-muted-foreground"
              >
                {day}
              </div>
            ))}
            
            {/* Calendar days */}
            {calendarDays.map((day, index) => {
              const dayDisabled = isDisabledDate(day.date);
              return (
                <button
                  key={index}
                  type="button"
                  disabled={dayDisabled}
                  onClick={() => handleSelectDate(day.date)}
                  className={cn(
                    'h-8 w-8 rounded-md text-sm transition-colors',
                    'hover:bg-accent hover:text-accent-foreground',
                    'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
                    !day.isCurrentMonth && 'text-muted-foreground/50',
                    isSelected(day.date) && 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground',
                    isToday(day.date) && !isSelected(day.date) && 'bg-accent text-accent-foreground',
                    dayDisabled && 'opacity-30 cursor-not-allowed hover:bg-transparent hover:text-inherit',
                  )}
                >
                  {day.date.getDate()}
                </button>
              );
            })}
          </div>
          
          {/* Quick actions */}
          <div className="flex justify-between mt-3 pt-3 border-t">
            {clearable ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange(undefined);
                setOpen(false);
              }}
            >
              Limpiar
            </Button>
            ) : (
              <span />
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={isDisabledDate(new Date())}
              onClick={() => {
                onChange(new Date());
                setOpen(false);
              }}
            >
              Hoy
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
