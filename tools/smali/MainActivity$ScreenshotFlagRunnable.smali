.class public final Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;
.super Ljava/lang/Object;
.implements Ljava/lang/Runnable;


# instance fields
.field private final activity:Lcom/myslei/diary/MainActivity;
.field private final allowScreenshots:Z


# direct methods
.method public constructor <init>(Lcom/myslei/diary/MainActivity;Z)V
    .locals 0

    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    iput-object p1, p0, Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;->activity:Lcom/myslei/diary/MainActivity;

    iput-boolean p2, p0, Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;->allowScreenshots:Z

    return-void
.end method


# virtual methods
.method public run()V
    .locals 3

    iget-object v0, p0, Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;->activity:Lcom/myslei/diary/MainActivity;

    invoke-virtual {v0}, Lcom/myslei/diary/MainActivity;->getWindow()Landroid/view/Window;

    move-result-object v0

    const/16 v1, 0x2000

    iget-boolean v2, p0, Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;->allowScreenshots:Z

    if-eqz v2, :deny_screenshots

    invoke-virtual {v0, v1}, Landroid/view/Window;->clearFlags(I)V

    return-void

    :deny_screenshots
    invoke-virtual {v0, v1}, Landroid/view/Window;->addFlags(I)V

    return-void
.end method
