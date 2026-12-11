package monitor

import (
	"context"
	"testing"
	"time"

	"onessh/internal/execx"
	"onessh/internal/store"
)

// 控制台把轮询从关闭改为开启后应立即采样一轮，而不是等满一个周期或重启进程。
func TestSetIntervalEnablesPollingAtRuntime(t *testing.T) {
	started := make(chan struct{}, 4)
	manager := newPollTestManager(t, 1, func(context.Context, store.Host) (Snapshot, error) {
		started <- struct{}{}
		return Snapshot{}, nil
	})
	manager.Exec = execx.New(t.TempDir())
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	manager.Start(ctx)

	select {
	case <-started:
		t.Fatal("轮询关闭时不应采样")
	case <-time.After(100 * time.Millisecond):
	}

	manager.SetInterval(time.Hour)
	waitForSamples(t, started, 1)
	if got := manager.Interval(); got != time.Hour {
		t.Fatalf("Interval() = %v，期望 1h", got)
	}
}
